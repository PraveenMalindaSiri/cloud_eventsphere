import { randomUUID } from 'node:crypto';
import Fastify, { LogController } from 'fastify';
import {
  ReservationError,
  unavailable,
  eventId,
  attendee,
  type Principal,
  type Confirmation,
} from './model.js';
import { capacityDto, type CapacityManagement } from './capacity-management.js';
import type { ReservationService } from './domain.js';
import type { HistoryService } from './history.js';

export function buildApp({
  logger = false,
  service,
  mode = 'local',
  authenticate,
  management,
  history,
}: {
  logger?: boolean;
  management?: CapacityManagement | (() => CapacityManagement);
  service?: ReservationService | (() => ReservationService);
  mode?: 'local' | 'aws';
  authenticate?: (authorization: unknown) => Promise<Principal>;
  history?: HistoryService | (() => HistoryService);
} = {}) {
  const app = Fastify({
    bodyLimit: 2048,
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

  if (mode === 'aws') {
    const principal = async (authorization: unknown) => {
      if (!authenticate) throw unavailable();
      return authenticate(authorization);
    };
    const data = () => {
      if (!service) throw unavailable();
      return typeof service === 'function' ? service() : service;
    };
    app.get('/api/v1/reservation/reservations', async (request) => {
      const trusted = await principal(request.headers.authorization);
      attendee(trusted);
      if (
        request.body !== undefined ||
        (request.headers['content-length'] !== undefined &&
          request.headers['content-length'] !== '0') ||
        request.headers['transfer-encoding'] !== undefined
      )
        throw new ReservationError('BAD_REQUEST');
      if (!history) throw unavailable();
      return (typeof history === 'function' ? history() : history).list(
        trusted,
        request.query as Record<string, unknown>,
      );
    });
    const dto = (row: Confirmation) => ({
      reservationId: row.reservationId,
      eventId: row.eventId,
      quantity: row.quantity,
      status: row.status,
      createdAt: row.createdAt,
    });
    const capacity = () => {
      if (!management) throw unavailable();
      return typeof management === 'function' ? management() : management;
    };
    const capacityPath =
      '/api/v1/reservation/organiser/events/:eventId/capacity';
    app.get(capacityPath, async (r) => ({
      capacity: capacityDto(
        await capacity().get(
          await principal(r.headers.authorization),
          (r.params as { eventId: string }).eventId,
        ),
      ),
    }));
    app.put(capacityPath, async (r) => ({
      capacity: capacityDto(
        await capacity().put(
          await principal(r.headers.authorization),
          (r.params as { eventId: string }).eventId,
          r.body,
          r.headers.authorization!,
        ),
      ),
    }));
    app.post('/api/v1/reservation/reservations', async (request) => {
      const trusted = await principal(request.headers.authorization);
      attendee(trusted);
      const body = request.body as Record<string, unknown> | null;
      if (
        request.headers['content-type']?.split(';')[0]?.trim().toLowerCase() !==
          'application/json' ||
        !body ||
        Array.isArray(body) ||
        Object.keys(body).sort().join() !== 'eventId,quantity' ||
        typeof body.eventId !== 'string' ||
        typeof body.quantity !== 'number' ||
        typeof request.headers['idempotency-key'] !== 'string'
      )
        throw new ReservationError('BAD_REQUEST');
      return {
        reservation: dto(
          await data().confirm(trusted, {
            eventId: body.eventId,
            quantity: body.quantity,
            idempotencyKey: request.headers['idempotency-key'],
          }),
        ),
      };
    });
    app.get(
      '/api/v1/reservation/reservations/:reservationId',
      async (request) => {
        const trusted = await principal(request.headers.authorization);
        return {
          reservation: dto(
            await data().own(
              trusted,
              (request.params as { reservationId: string }).reservationId,
            ),
          ),
        };
      },
    );
  }

  app.setErrorHandler((error, request, reply) => {
    const statusCode =
      error instanceof ReservationError
        ? {
            BAD_REQUEST: 400,
            UNAUTHENTICATED: 401,
            FORBIDDEN: 403,
            NOT_FOUND: 404,
            IDEMPOTENCY_CONFLICT: 409,
            CAPACITY_EXHAUSTED: 409,
            CONFIGURATION_CONFLICT: 409,
            DEPENDENCY_UNAVAILABLE: 503,
          }[error.code]
        : typeof error === 'object' &&
            error !== null &&
            'statusCode' in error &&
            typeof error.statusCode === 'number' &&
            error.statusCode >= 400 &&
            error.statusCode < 500
          ? error.statusCode === 415
            ? 400
            : error.statusCode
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
          statusCode === 401
            ? 'Authentication required'
            : statusCode === 403
              ? 'Required group access needed'
              : statusCode === 409
                ? error instanceof ReservationError &&
                  error.code === 'IDEMPOTENCY_CONFLICT'
                  ? 'Idempotency key conflicts with a previous request'
                  : error instanceof ReservationError &&
                      error.code === 'CONFIGURATION_CONFLICT'
                    ? 'Refresh capacity; the version or booked places prevent this change'
                    : 'Insufficient available capacity'
                : statusCode === 503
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
