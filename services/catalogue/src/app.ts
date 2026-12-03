import { createWeather, type WeatherResult } from './weather.js';
import {
  ManagementError,
  ownedDto,
  type Management,
  type Principal,
} from './management.js';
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
  mode = 'local',
  authenticate,
  management,
  weather = createWeather(),
}: {
  weather?: (
    event: import('./events.js').PublicEvent,
  ) => Promise<WeatherResult>;
  logger?: boolean;
  mode?: 'local' | 'aws';
  authenticate?: (authorization: unknown) => Promise<Principal>;
  management?: Management | (() => Management);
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

  app.get(
    '/api/v1/catalogue/events/:eventId/weather',
    async (request, reply) => {
      const { eventId } = request.params as { eventId: string };
      if (
        !uuidPattern.test(eventId) ||
        Object.keys(request.query as object).length
      )
        throw new CatalogueInputError();
      const event = await data().get(eventId.toLowerCase());
      if (!event)
        return reply.code(404).send({
          error: {
            code: 'NOT_FOUND',
            message: 'Event not found',
            requestId: request.id,
          },
        });
      return weather(publicEvent(event));
    },
  );

  if (mode === 'aws') {
    const data = () => {
      if (!management) throw new DependencyUnavailableError();
      return typeof management === 'function' ? management() : management;
    };
    const principal = async (auth: unknown) => {
      if (!authenticate) throw new DependencyUnavailableError();
      return authenticate(auth);
    };
    const base = '/api/v1/catalogue/organiser/events';
    app.get(base, async (r) =>
      data().list(
        await principal(r.headers.authorization),
        r.query as Record<string, unknown>,
      ),
    );
    app.post(base, async (r) => ({
      event: ownedDto(
        await data().create(await principal(r.headers.authorization), r.body),
      ),
    }));
    app.get(base + '/:eventId', async (r) => ({
      event: ownedDto(
        await data().own(
          await principal(r.headers.authorization),
          (r.params as { eventId: string }).eventId,
        ),
      ),
    }));
    app.put(base + '/:eventId', async (r) => ({
      event: ownedDto(
        await data().edit(
          await principal(r.headers.authorization),
          (r.params as { eventId: string }).eventId,
          r.body,
        ),
      ),
    }));
    app.post(base + '/:eventId/publish', async (r) => ({
      event: ownedDto(
        await data().publish(
          await principal(r.headers.authorization),
          (r.params as { eventId: string }).eventId,
          r.body,
          r.headers.authorization!,
        ),
      ),
    }));
  }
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
      error instanceof ManagementError
        ? {
            BAD_REQUEST: 400,
            UNAUTHENTICATED: 401,
            FORBIDDEN: 403,
            NOT_FOUND: 404,
            VERSION_CONFLICT: 409,
            NOT_READY: 409,
            DEPENDENCY_UNAVAILABLE: 503,
          }[error.code]
        : error instanceof DependencyUnavailableError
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
          error instanceof ManagementError
            ? error.code
            : statusCode === 503
              ? 'DEPENDENCY_UNAVAILABLE'
              : statusCode === 500
                ? 'INTERNAL_ERROR'
                : 'BAD_REQUEST',
        message:
          statusCode === 503
            ? 'Catalogue temporarily unavailable'
            : statusCode === 500
              ? 'Unexpected server error'
              : statusCode === 401
                ? 'Authentication required'
                : statusCode === 403
                  ? 'Organiser access required'
                  : statusCode === 404
                    ? 'Event not found'
                    : statusCode === 409
                      ? 'Refresh the event and check capacity readiness'
                      : 'Invalid request',
        requestId: request.id,
      },
    });
  });

  return app;
}
