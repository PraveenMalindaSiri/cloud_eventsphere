import {
  Log,
  UserManager,
  WebStorageStateStore,
  type User,
} from 'oidc-client-ts';
import { returnDestination } from './router';
Log.setLevel(Log.NONE);
export type PublicAuth = {
  region: string;
  poolId: string;
  clientId: string;
  domain: string;
  appOrigin?: string;
};
export function applicationOrigin(value: unknown = 'http://localhost:5173') {
  const origin = String(value);
  if (
    origin !== 'http://localhost:5173' &&
    !/^https:\/\/d[a-z0-9]+\.cloudfront\.net$/.test(origin)
  )
    throw new Error('Sign-in application origin unavailable');
  return origin;
}
export function assertApplicationOrigin(config: PublicAuth, actual: string) {
  if (actual !== applicationOrigin(config.appOrigin))
    throw new Error('Use the configured application origin');
}
export function publicAuth(
  env: Record<string, unknown>,
): PublicAuth | undefined {
  if (!env.VITE_DEPLOYMENT_ENV || env.VITE_DEPLOYMENT_ENV === 'preview')
    return undefined;
  if (env.VITE_DEPLOYMENT_ENV !== 'aws')
    throw new Error('Unsupported frontend deployment mode');
  const region = String(env.VITE_AWS_REGION ?? ''),
    poolId = String(env.VITE_COGNITO_POOL_ID ?? ''),
    clientId = String(env.VITE_COGNITO_CLIENT_ID ?? ''),
    domain = String(env.VITE_COGNITO_DOMAIN ?? '');
  if (
    !/^[a-z]{2}(?:-[a-z]+){1,2}-[1-9]$/.test(region) ||
    /^(cn-|us-gov-|us-iso)/.test(region) ||
    !new RegExp(`^${region}_[A-Za-z0-9]+$`).test(poolId) ||
    !/^[a-z0-9]{10,128}$/.test(clientId) ||
    !new RegExp(
      `^https://[a-z0-9-]+\\.auth\\.${region}\\.amazoncognito\\.com$`,
    ).test(domain)
  )
    throw new Error('Sign-in configuration unavailable');
  const appOrigin = applicationOrigin(env.VITE_APP_ORIGIN);
  if (appOrigin.startsWith('https:') && env.VITE_API_BASE_URL !== '')
    throw new Error('Hosted APIs must use the application origin');
  return { region, poolId, clientId, domain, appOrigin };
}
export function authSettings(config: PublicAuth, storage: Storage) {
  const issuer = `https://cognito-idp.${config.region}.amazonaws.com/${config.poolId}`;
  return {
    authority: issuer,
    client_id: config.clientId,
    redirect_uri: applicationOrigin(config.appOrigin) + '/auth/callback',
    post_logout_redirect_uri: applicationOrigin(config.appOrigin) + '/',
    response_type: 'code',
    scope: 'openid profile',
    disablePKCE: false,
    automaticSilentRenew: false,
    monitorSession: false,
    loadUserInfo: false,
    userStore: new WebStorageStateStore({ store: storage }),
    stateStore: new WebStorageStateStore({ store: storage }),
    metadata: {
      issuer,
      authorization_endpoint: config.domain + '/oauth2/authorize',
      token_endpoint: config.domain + '/oauth2/token',
      jwks_uri: issuer + '/.well-known/jwks.json',
    },
  };
}
export function logoutUrl(config: PublicAuth) {
  return `${config.domain}/logout?${new URLSearchParams({ client_id: config.clientId, logout_uri: applicationOrigin(config.appOrigin) + '/' })}`;
}
export const isAttendee = (user: User | null) =>
  Boolean(
    user &&
    !user.expired &&
    Array.isArray(user.profile['cognito:groups']) &&
    user.profile['cognito:groups'].includes('attendee'),
  );
export const isStaff = (user: User | null) =>
  Boolean(
    user &&
    !user.expired &&
    Array.isArray(user.profile['cognito:groups']) &&
    user.profile['cognito:groups'].includes('venue-staff'),
  );
let manager: UserManager | undefined;
let callbackWork: { url: string; promise: Promise<User> } | undefined;
export function finishSignIn(
  client: Pick<UserManager, 'signinRedirectCallback'>,
  url: string,
) {
  if (callbackWork?.url !== url)
    callbackWork = { url, promise: client.signinRedirectCallback(url) };
  return callbackWork.promise;
}
export function authManager(config: PublicAuth) {
  assertApplicationOrigin(config, window.location.origin);
  return (manager ??= new UserManager(
    authSettings(config, window.sessionStorage),
  ));
}

export const isOrganiser = (user: User | null) =>
  Boolean(
    user &&
    !user.expired &&
    Array.isArray(user.profile['cognito:groups']) &&
    user.profile['cognito:groups'].includes('organiser'),
  );

export function startSignIn(
  client: Pick<UserManager, 'signinRedirect'>,
  destination: unknown = '/',
) {
  return client.signinRedirect({
    nonce: crypto.randomUUID(),
    state: { returnTo: returnDestination(destination) },
  });
}
export const accessReady = (user: User | null) =>
  isAttendee(user) || isOrganiser(user) || isStaff(user);
