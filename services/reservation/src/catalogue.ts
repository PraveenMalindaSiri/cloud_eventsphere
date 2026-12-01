import http from 'node:http';
import {
  unavailable,
  utc,
  uuid,
  type CatalogueEvent,
  type Catalogue,
} from './model.js';

export function catalogueBase(env: NodeJS.ProcessEnv) {
  let url: URL;
  try {
    url = new URL(env.CATALOGUE_GATEWAY_BASE_URL ?? '');
  } catch {
    throw unavailable();
  }
  const lambda = Boolean(env.AWS_LAMBDA_FUNCTION_NAME);
  if (
    url.protocol !== 'http:' ||
    url.port !== '4566' ||
    !(
      lambda
        ? ['localhost.localstack.cloud']
        : ['127.0.0.1', 'localhost', '[::1]']
    ).includes(url.hostname) ||
    !/^\/_aws\/execute-api\/[a-z0-9]+\/local$/.test(url.pathname) ||
    url.search ||
    url.hash ||
    url.username ||
    url.password
  )
    throw unavailable();
  if (!lambda) url.hostname = '127.0.0.1';
  return url.href;
}
export function parseCatalogueEvent(
  value: unknown,
  id: string,
): CatalogueEvent {
  const row = (value as { event?: CatalogueEvent } | null)?.event;
  if (
    !row ||
    Object.keys(row).sort().join() !==
      'description,eventId,startsAt,title,venue' ||
    row.eventId !== id ||
    !uuid.test(row.eventId) ||
    !utc(row.startsAt) ||
    ![row.title, row.description, row.venue].every(
      (v) => typeof v === 'string' && v.trim().length > 0,
    ) ||
    row.title.length > 120 ||
    row.description.length > 2000 ||
    row.venue.length > 120
  )
    throw unavailable();
  return row;
}
export function createCatalogue(base: string): Catalogue {
  let host: string;
  try {
    host = new URL(base).hostname;
  } catch {
    throw unavailable();
  }
  base = catalogueBase({
    CATALOGUE_GATEWAY_BASE_URL: base,
    ...(host === 'localhost.localstack.cloud'
      ? { AWS_LAMBDA_FUNCTION_NAME: 'local' }
      : {}),
  });
  const agent = new http.Agent({ keepAlive: true, proxyEnv: {} });
  return {
    async get(id, signal) {
      if (!uuid.test(id)) throw unavailable();
      return new Promise((resolve, reject) => {
        const request = http.get(
          `${base}/api/v1/catalogue/events/${id}`,
          {
            agent,
            signal: AbortSignal.any([signal, AbortSignal.timeout(2000)]),
          },
          (response) => {
            const chunks: Buffer[] = [];
            let size = 0;
            response.on('error', () => reject(unavailable()));
            response.on('data', (chunk: Buffer) => {
              size += chunk.length;
              if (size > 65536) {
                response.destroy();
                reject(unavailable());
              } else chunks.push(chunk);
            });
            response.on('end', () => {
              if (response.statusCode === 404) {
                resolve(undefined);
                return;
              }
              if (response.statusCode !== 200) {
                reject(unavailable());
                return;
              }
              try {
                resolve(
                  parseCatalogueEvent(
                    JSON.parse(Buffer.concat(chunks).toString('utf8')),
                    id,
                  ),
                );
              } catch {
                reject(unavailable());
              }
            });
          },
        );
        request.on('error', () => reject(unavailable()));
      });
    },
  };
}
