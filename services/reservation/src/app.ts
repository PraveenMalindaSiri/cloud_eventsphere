import { randomUUID } from 'node:crypto';
import Fastify, { LogController } from 'fastify';
import { ReservationError, unavailable, eventId } from './model.js';
import type { ReservationService } from './domain.js';

export function buildApp({
  logger = false,
  service,
}: {
  logger?: boolean;
  service?: ReservationService | (() => ReservationService);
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

  app.get('/api/v1/reservation/health', async (_request, reply) => {
    reply.header('cache-control', 'no-store');
    return { service: 'reservation', status: 'ok', version: '0.1.0' };
  });

  app.get(
    '/api/v1/reservation/events/:eventId/availability',
    async (request) => {
      const id = eventId((request.params as { eventId: string }).eventId);
      if (!service) throw unavailable();
      return (typeof service === 'function' ? service() : service).availability(
        id,
      );
    },
  );

  app.setNotFoundHandler((request, reply) => {
    reply.code(404).send({
      error: {
        code: 'NOT_FOUND',
        message: 'Route not found',
        requestId: request.id,
      },
    });
  });

  app.setErrorHandler((error, request, reply) => {
    const statusCode =
      error instanceof ReservationError
        ? {
            BAD_REQUEST: 400,
            FORBIDDEN: 403,
            NOT_FOUND: 404,
            IDEMPOTENCY_CONFLICT: 409,
            CAPACITY_EXHAUSTED: 409,
            DEPENDENCY_UNAVAILABLE: 503,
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
          error instanceof ReservationError
            ? error.code
            : statusCode === 500
              ? 'INTERNAL_ERROR'
              : 'BAD_REQUEST',
        message:
          statusCode === 503
            ? 'Reservation temporarily unavailable'
            : statusCode === 404
              ? 'Event not found'
              : statusCode === 500
                ? 'Unexpected server error'
                : 'Invalid request',
        requestId: request.id,
      },
    });
  });

  return app;
}
