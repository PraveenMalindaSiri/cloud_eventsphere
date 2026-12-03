import http from 'node:http';
import https from 'node:https';
import {
  ReservationError as Failure,
  unavailable,
  uuid as uuidPattern,
  utc as isUtc,
} from './model.js';
import type { OwnerProof } from './capacity-management.js';
export function privateBase(env: NodeJS.ProcessEnv) {
  let u: URL;
  try {
    u = new URL(env.CATALOGUE_GATEWAY_BASE_URL ?? '');
  } catch {
    throw unavailable();
  }
  if (u.username || u.password || u.search || u.hash) throw unavailable();
  if (env.DEPLOYMENT_ENV === 'aws') {
    const region = env.DEPLOYMENT_REGION ?? '';
    if (
      !/^[a-z]{2}(?:-[a-z]+){1,2}-[1-9]$/.test(region) ||
      /^(cn-|us-gov-|us-iso)/.test(region) ||
      u.protocol !== 'https:' ||
      u.port ||
      !new RegExp(
        '^[a-z0-9]+\\.execute-api\\.' + region + '\\.amazonaws\\.com$',
      ).test(u.hostname) ||
      u.pathname !== '/pilot'
    )
      throw unavailable();
  } else if (env.DEPLOYMENT_ENV === 'local') {
    if (
      u.protocol !== 'http:' ||
      u.port !== '4566' ||
      !(
        env.AWS_LAMBDA_FUNCTION_NAME
          ? ['localhost.localstack.cloud']
          : ['127.0.0.1', 'localhost', '[::1]']
      ).includes(u.hostname) ||
      !/^\/_aws\/execute-api\/[a-z0-9]+\/local$/.test(u.pathname)
    )
      throw unavailable();
  } else throw unavailable();
  return u.href;
}
export function parseOwned(value: unknown, id: string) {
  const r = (value as { event?: Record<string, unknown> })?.event;
  if (
    !r ||
    Object.keys(r).sort().join() !==
      'createdAt,description,eventId,publicationStatus,startsAt,title,updatedAt,venue,version' ||
    r.eventId !== id ||
    !uuidPattern.test(id) ||
    !isUtc(r.startsAt) ||
    !isUtc(r.createdAt) ||
    !isUtc(r.updatedAt) ||
    !['draft', 'published'].includes(String(r.publicationStatus)) ||
    !Number.isSafeInteger(r.version) ||
    Number(r.version) < 0 ||
    ![r.title, r.description, r.venue].every(
      (v) => typeof v === 'string' && v.trim().length > 0,
    ) ||
    String(r.title).length > 120 ||
    String(r.description).length > 2000 ||
    String(r.venue).length > 120
  )
    throw unavailable();
  return { eventId: id };
}
export function createOwnerProof(
  env: NodeJS.ProcessEnv,
  injectedRequest?: typeof http.request,
): OwnerProof {
  const base = privateBase(env),
    aws = env.DEPLOYMENT_ENV === 'aws',
    request = injectedRequest ?? (aws ? https.request : http.request),
    agent = aws
      ? new https.Agent({
          keepAlive: true,
          proxyEnv: {},
          rejectUnauthorized: true,
        })
      : new http.Agent({ keepAlive: true, proxyEnv: {} });
  return {
    async get(id, authorization, signal) {
      if (
        !uuidPattern.test(id) ||
        typeof authorization !== 'string' ||
        authorization.length > 8192 ||
        !/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(
          authorization,
        )
      )
        throw unavailable();
      return new Promise((resolve, reject) => {
        const req = request(
          base + '/api/v1/catalogue/organiser/events/' + id,
          {
            method: 'GET',
            headers: { Authorization: authorization },
            agent,
            signal: AbortSignal.any([signal, AbortSignal.timeout(2000)]),
          },
          (response) => {
            const chunks: Buffer[] = [];
            let size = 0;
            response.on('error', () => reject(unavailable()));
            response.on('aborted', () => reject(unavailable()));
            response.on('data', (chunk: Buffer) => {
              size += chunk.length;
              if (size > 16384) {
                response.destroy();
                reject(unavailable());
              } else chunks.push(chunk);
            });
            response.on('end', () => {
              if (response.statusCode === 404) {
                resolve(undefined);
                return;
              }
              if ([401, 403].includes(response.statusCode ?? 0)) {
                reject(
                  new Failure(
                    response.statusCode === 401
                      ? 'UNAUTHENTICATED'
                      : 'FORBIDDEN',
                  ),
                );
                return;
              }
              if (response.statusCode !== 200) {
                reject(unavailable());
                return;
              }
              try {
                resolve(
                  parseOwned(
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
        req.on('error', () => reject(unavailable()));
        req.end();
      });
    },
  };
}
