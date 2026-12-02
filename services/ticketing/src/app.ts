import { randomUUID } from 'node:crypto';
import Fastify, { LogController } from 'fastify';
import {
  TicketingError,
  unavailable,
  publicTickets,
  type Principal,
} from './model.js';
import type { Ticketing } from './domain.js';

export function buildApp({
  logger = false,
  mode = 'local',
  authenticate,
  service,
}: {
  logger?: boolean;
  mode?: 'local' | 'aws';
  authenticate?: (authorization: unknown) => Promise<Principal>;
  service?: Ticketing | (() => Ticketing);
} = {}) {
  const app = Fastify({
    logger,
    logController: new LogController({ disableRequestLogging: true }),
    requestIdHeader: false,
    genReqId: () => randomUUID(),
    forceCloseConnections: true,
  });

  app.addHook('onRequest', async (request, reply) => {
    reply.header('x-request-id', request.id);
    reply.header('cache-control', 'no-store');
  });
  app.addHook('onResponse', async (request, reply) => {
    request.log.info(
      {
        requestId: request.id,
        method: request.method,
        route: request.routeOptions.url ?? 'unmatched',
        statusCode: reply.statusCode,
      },
      'request completed',
    );
  });

  app.get('/api/v1/ticketing/health', async (_request, reply) => {
    reply.header('cache-control', 'no-store');
    return { service: 'ticketing', status: 'ok', version: '0.1.0' };
  });

  app.setNotFoundHandler((request, reply) => {
    reply.code(404).send({
      error: {
        code: 'NOT_FOUND',
        message: 'Route not found',
        requestId: request.id,
      },
    });
  });
  if (mode === 'aws') {
    app.get(
      '/api/v1/ticketing/reservations/:reservationId/tickets',
      async (request) => {
        if (!authenticate || !service) throw unavailable();
        const principal = await authenticate(request.headers.authorization);
        return {
          ticketSet: publicTickets(
            await (typeof service === 'function' ? service() : service).own(
              principal,
              (request.params as { reservationId: string }).reservationId,
            ),
          ),
        };
      },
    );

    app.post(
      '/api/v1/ticketing/reservations/:reservationId/tickets/:ticketId/entry',
      async (request) => {
        if (!authenticate || !service) throw unavailable();
        const principal = await authenticate(request.headers.authorization);
        const params = request.params as {
          reservationId: string;
          ticketId: string;
        };
        return {
          entry: await (
            typeof service === 'function' ? service() : service
          ).entry(
            principal,
            params.reservationId,
            params.ticketId,
            request.body,
            request.headers['idempotency-key'],
          ),
        };
      },
    );
  }
  app.setErrorHandler((error, request, reply) => {
    const statusCode =
      error instanceof TicketingError
        ? {
            BAD_REQUEST: 400,
            UNAUTHENTICATED: 401,
            FORBIDDEN: 403,
            NOT_FOUND: 404,
            DEPENDENCY_UNAVAILABLE: 503,
            INVALID_EVENT: 400,
            SOURCE_CONFLICT: 409,
            ALREADY_USED: 409,
          }[error.code]
        : typeof error === 'object' &&
            error !== null &&
            'statusCode' in error &&
            typeof error.statusCode === 'number' &&
            error.statusCode >= 400 &&
            error.statusCode < 500
          ? error.statusCode
          : 500;
    if (statusCode === 500)
      request.log.error(
        { requestId: request.id },
        'unexpected request failure',
      );
    reply.code(statusCode).send({
      error: {
        code:
          error instanceof TicketingError
            ? error.code
            : statusCode === 500
              ? 'INTERNAL_ERROR'
              : 'BAD_REQUEST',
        message:
          statusCode === 500
            ? 'Unexpected server error'
            : statusCode === 401
              ? 'Authentication required'
              : statusCode === 403
                ? 'Required group access needed'
                : statusCode === 404
                  ? 'Tickets not found'
                  : statusCode === 503
                    ? 'Ticketing temporarily unavailable'
                    : 'Invalid request',
        requestId: request.id,
      },
    });
  });

  return app;
}
