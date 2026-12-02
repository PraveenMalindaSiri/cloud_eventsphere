import { CognitoJwtVerifier } from 'aws-jwt-verify';
import {
  JwtBaseError,
  FetchError,
  JwksValidationError,
  JwkValidationError,
  JwksNotAvailableInCacheError,
} from 'aws-jwt-verify/error';
import { SimpleFetcher } from 'aws-jwt-verify/https';
import { SimpleJwksCache } from 'aws-jwt-verify/jwk';
import {
  ReservationError,
  subjectValid,
  unavailable,
  type Principal,
} from './model.js';

export function createAccessVerifier(env: NodeJS.ProcessEnv) {
  const region = env.DEPLOYMENT_REGION ?? '',
    pool = env.COGNITO_POOL_ID ?? '',
    client = env.COGNITO_CLIENT_ID ?? '';
  if (
    env.DEPLOYMENT_ENV !== 'aws' ||
    !/^[a-z]{2}(?:-[a-z]+){1,2}-[1-9]$/.test(region) ||
    /^(cn-|us-gov-|us-iso)/.test(region) ||
    !new RegExp(`^${region}_[A-Za-z0-9]+$`).test(pool) ||
    !/^[a-z0-9]{10,128}$/.test(client)
  )
    throw unavailable();
  return CognitoJwtVerifier.create(
    { userPoolId: pool, clientId: client, tokenUse: 'access' },
    {
      jwksCache: new SimpleJwksCache({
        fetcher: new SimpleFetcher({
          defaultRequestOptions: {
            responseTimeout: 1200,
            socketTimeout: 1200,
            rejectUnauthorized: true,
          },
        }),
      }),
    },
  );
}
export function authorizeWith(verifier: {
  verify(value: string): Promise<{ sub: string; 'cognito:groups'?: string[] }>;
}) {
  return async (authorization: unknown): Promise<Principal> => {
    if (
      typeof authorization !== 'string' ||
      authorization.length > 8192 ||
      !/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(
        authorization,
      )
    )
      throw new ReservationError('UNAUTHENTICATED');
    let claims;
    try {
      claims = await verifier.verify(authorization.slice(7));
    } catch (error) {
      if (
        error instanceof FetchError ||
        error instanceof JwksValidationError ||
        error instanceof JwkValidationError ||
        error instanceof JwksNotAvailableInCacheError
      )
        throw unavailable();
      if (error instanceof JwtBaseError)
        throw new ReservationError('UNAUTHENTICATED');
      throw unavailable();
    }
    if (!subjectValid(claims.sub))
      throw new ReservationError('UNAUTHENTICATED');
    if (
      !Array.isArray(claims['cognito:groups']) ||
      !claims['cognito:groups'].includes('attendee')
    )
      throw new ReservationError('FORBIDDEN');
    return { subject: claims.sub, role: 'attendee' };
  };
}
let authenticate: ReturnType<typeof authorizeWith> | undefined;
export async function authenticateRequest(authorization: unknown) {
  if (
    typeof authorization !== 'string' ||
    authorization.length > 8192 ||
    !/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(
      authorization,
    )
  )
    throw new ReservationError('UNAUTHENTICATED');
  authenticate ??= authorizeWith(createAccessVerifier(process.env));
  return authenticate(authorization);
}
