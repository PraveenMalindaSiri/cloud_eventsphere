import { randomUUID } from 'node:crypto';
import Fastify, { LogController } from 'fastify';
import {
  CatalogueInputError,
  DependencyUnavailableError,
  listInput,
  publicEvent,
  uuidPattern,
  type EventRepository,
} from './events.js';

export function buildApp({
  logger = false,
  repository,
}: {
  logger?: boolean;
  repository?: EventRepository | (() => EventRepository);
} = {}) {
  const data = () => {
    if (!repository) throw new DependencyUnavailableError();
    return typeof repository === 'function' ? repository() : repository;
  };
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

  app.get('/api/v1/catalogue/health', async (_request, reply) => {
    reply.header('cache-control', 'no-store');
    return { service: 'catalogue', status: 'ok', version: '0.1.0' };
  });

  app.get('/api/v1/catalogue/events', async (request) => {
    const input = listInput(request.query as Record<string, unknown>);
    const page = await data().list(input.limit, input.startKey);
    return { items: page.items.map(publicEvent), nextCursor: page.nextCursor };
  });
  app.get('/api/v1/catalogue/events/:eventId', async (request, reply) => {
    const { eventId } = request.params as { eventId: string };
    if (!uuidPattern.test(eventId)) throw new CatalogueInputError();
    const event = await data().get(eventId.toLowerCase());
    if (!event)
      return reply.code(404).send({
        error: {
          code: 'NOT_FOUND',
          message: 'Event not found',
          requestId: request.id,
        },
      });
    return { event: publicEvent(event) };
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

  app.setErrorHandler((error, request, reply) => {
    const statusCode =
      error instanceof DependencyUnavailableError
        ? 503
        : error instanceof CatalogueInputError
          ? 400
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
          statusCode === 503
            ? 'DEPENDENCY_UNAVAILABLE'
            : statusCode === 500
              ? 'INTERNAL_ERROR'
              : 'BAD_REQUEST',
        message:
          statusCode === 503
            ? 'Catalogue temporarily unavailable'
            : statusCode === 500
              ? 'Unexpected server error'
              : 'Invalid request',
        requestId: request.id,
      },
    });
  });

  return app;
}
