import http from 'node:http';
import https from 'node:https';
import {
  ManagementError as Failure,
  unavailable,
  type Readiness,
  type ReadyCapacity,
} from './management.js';
import { uuidPattern, isUtc } from './events.js';
export function privateBase(env: NodeJS.ProcessEnv) {
  let u: URL;
  try {
    u = new URL(env.RESERVATION_GATEWAY_BASE_URL ?? '');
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
export function parseCapacity(value: unknown, id: string): ReadyCapacity {
  const r = (value as { capacity?: ReadyCapacity })?.capacity;
  if (
    !r ||
    Object.keys(r).sort().join() !==
      'configurationVersion,createdAt,eventId,remainingCapacity,state,totalCapacity,updatedAt' ||
    r.eventId !== id ||
    !uuidPattern.test(id) ||
    !Number.isSafeInteger(r.totalCapacity) ||
    r.totalCapacity < 0 ||
    r.totalCapacity > 1000000 ||
    !Number.isSafeInteger(r.remainingCapacity) ||
    r.remainingCapacity < 0 ||
    r.remainingCapacity > r.totalCapacity ||
    !Number.isSafeInteger(r.configurationVersion) ||
    r.configurationVersion < 1 ||
    !['open', 'closed'].includes(r.state) ||
    !isUtc(r.createdAt) ||
    !isUtc(r.updatedAt)
  )
    throw unavailable();
  return r;
}
export function createReadiness(
  env: NodeJS.ProcessEnv,
  injectedRequest?: typeof http.request,
): Readiness {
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
          base + '/api/v1/reservation/organiser/events/' + id + '/capacity',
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
                  parseCapacity(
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
