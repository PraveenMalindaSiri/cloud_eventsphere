import https from 'node:https';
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
  if (env.DEPLOYMENT_ENV === 'aws') {
    const region = env.DEPLOYMENT_REGION ?? '';
    if (
      !/^[a-z]{2}(?:-[a-z]+){1,2}-[1-9]$/.test(region) ||
      /^(cn-|us-gov-|us-iso)/.test(region) ||
      url.protocol !== 'https:' ||
      url.port ||
      !new RegExp(
        `^[a-z0-9]+\\.execute-api\\.${region}\\.amazonaws\\.com$`,
      ).test(url.hostname) ||
      url.pathname !== '/pilot' ||
      url.search ||
      url.hash ||
      url.username ||
      url.password
    )
      throw unavailable();
    return url.href;
  }
  throw unavailable();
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
export function createCatalogue(base: string, region?: string): Catalogue {
  base = catalogueBase({
    DEPLOYMENT_ENV: 'aws',
    DEPLOYMENT_REGION: region,
    CATALOGUE_GATEWAY_BASE_URL: base,
  });
  const agent = new https.Agent({
    keepAlive: true,
    proxyEnv: {},
    rejectUnauthorized: true,
  });
  return {
    async get(id, signal) {
      if (!uuid.test(id)) throw unavailable();
      return new Promise((resolve, reject) => {
        const request = https.get(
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
