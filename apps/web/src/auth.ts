import {
  Log,
  UserManager,
  WebStorageStateStore,
  type User,
} from 'oidc-client-ts';
Log.setLevel(Log.NONE);
export type PublicAuth = {
  region: string;
  poolId: string;
  clientId: string;
  domain: string;
};
export function publicAuth(
  env: Record<string, unknown>,
): PublicAuth | undefined {
  if (env.VITE_DEPLOYMENT_ENV !== 'aws') return undefined;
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
  return { region, poolId, clientId, domain };
}
export function authSettings(config: PublicAuth, storage: Storage) {
  const issuer = `https://cognito-idp.${config.region}.amazonaws.com/${config.poolId}`;
  return {
    authority: issuer,
    client_id: config.clientId,
    redirect_uri: 'http://localhost:5173/auth/callback',
    post_logout_redirect_uri: 'http://localhost:5173/',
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
  return `${config.domain}/logout?${new URLSearchParams({ client_id: config.clientId, logout_uri: 'http://localhost:5173/' })}`;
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
  if (window.location.origin !== 'http://localhost:5173')
    throw new Error('Use the configured localhost origin');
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

export function startSignIn(client: Pick<UserManager, 'signinRedirect'>) {
  return client.signinRedirect({ nonce: crypto.randomUUID() });
}
export const accessReady = (user: User | null) =>
  isAttendee(user) || isOrganiser(user) || isStaff(user);
