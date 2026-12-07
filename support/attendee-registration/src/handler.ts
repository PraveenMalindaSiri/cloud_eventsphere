import {
  AdminAddUserToGroupCommand,
  CognitoIdentityProviderClient,
} from '@aws-sdk/client-cognito-identity-provider';
import { fromEnv } from '@aws-sdk/credential-providers';
import { Agent } from 'node:https';

const failure = () =>
  new Error(
    'Account access setup failed. Account confirmation may have completed; contact the operator and sign in again after access is verified.',
  );
const regionValid = (v: unknown): v is string =>
  typeof v === 'string' &&
  /^[a-z]{2}(?:-[a-z]+){1,2}-[1-9]$/.test(v) &&
  !/^(cn-|us-gov-|us-iso)/.test(v);
type Event = {
  version: string;
  region: string;
  userPoolId: string;
  userName: string;
  triggerSource: string;
  callerContext: { clientId: string };
  request: { userAttributes?: Record<string, unknown> };
  response: Record<string, unknown>;
};
type Sender = {
  send(
    command: AdminAddUserToGroupCommand,
    options: { abortSignal: AbortSignal },
  ): Promise<unknown>;
};
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
function trustedEvent(value: unknown, region: string): Event {
  const e = value as Event;
  if (
    !regionValid(region) ||
    !object(e) ||
    e.version !== '1' ||
    e.region !== region ||
    typeof e.userPoolId !== 'string' ||
    e.userPoolId.length > 55 ||
    !new RegExp('^' + region + '_[A-Za-z0-9]+$').test(e.userPoolId) ||
    typeof e.userName !== 'string' ||
    e.userName.length < 1 ||
    e.userName.length > 128 ||
    !/^[\p{L}\p{M}\p{S}\p{N}\p{P}]+$/u.test(e.userName) ||
    !object(e.callerContext) ||
    typeof e.callerContext.clientId !== 'string' ||
    !/^[A-Za-z0-9]{1,128}$/.test(e.callerContext.clientId) ||
    !object(e.request) ||
    !object(e.response) ||
    ![
      'PostConfirmation_ConfirmSignUp',
      'PostConfirmation_ConfirmForgotPassword',
    ].includes(e.triggerSource)
  )
    throw failure();
  return e;
}
export function createHandler({
  region,
  client,
  deadlineMs = 2500,
}: {
  region: string;
  client: Sender;
  deadlineMs?: number;
}) {
  if (!Number.isInteger(deadlineMs) || deadlineMs < 1 || deadlineMs > 2500)
    throw failure();
  return async (value: unknown) => {
    const event = trustedEvent(value, region);
    // Password reset must never turn administrator-created staff into attendees.
    if (event.triggerSource === 'PostConfirmation_ConfirmForgotPassword')
      return value;
    const attrs = event.request.userAttributes;
    if (
      !object(attrs) ||
      ![true, 'true'].includes(attrs.email_verified as boolean | string) ||
      typeof attrs.email !== 'string' ||
      attrs.email.length > 2048 ||
      !/^[^\s@]+@[^\s@]+$/.test(attrs.email) ||
      typeof attrs.sub !== 'string' ||
      attrs.sub.length < 1 ||
      attrs.sub.length > 128 ||
      /[\s\p{C}]/u.test(attrs.sub)
    )
      throw failure();
    const intent = Object.hasOwn(attrs, 'custom:account_type')
      ? attrs['custom:account_type']
      : 'attendee';
    if (intent !== 'attendee' && intent !== 'organiser') throw failure();
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            controller.abort();
            reject(failure());
          }, deadlineMs);
        }),
        Promise.resolve().then(() =>
          client.send(
            new AdminAddUserToGroupCommand({
              UserPoolId: event.userPoolId,
              Username: event.userName,
              GroupName: intent === 'organiser' ? 'organiser' : 'attendee',
            }),
            { abortSignal: controller.signal },
          ),
        ),
      ]);
      return value;
    } catch {
      throw failure();
    } finally {
      clearTimeout(timer);
    }
  };
}
export function runtimeClient(env: NodeJS.ProcessEnv) {
  const region = env.DEPLOYMENT_REGION ?? '',
    prefix = env.DEPLOYMENT_PREFIX ?? '';
  if (
    env.DEPLOYMENT_ENV !== 'aws' ||
    !regionValid(region) ||
    !/^eventsphere-[a-z0-9][a-z0-9-]{2,24}$/.test(prefix) ||
    env.AWS_LAMBDA_FUNCTION_NAME !== prefix + '-attendee-registration' ||
    env.AWS_REGION !== region ||
    !env.AWS_ACCESS_KEY_ID ||
    env.AWS_ACCESS_KEY_ID === 'test' ||
    !env.AWS_SECRET_ACCESS_KEY ||
    !env.AWS_SESSION_TOKEN ||
    Object.keys(env).some((k) => k.startsWith('AWS_ENDPOINT_URL') && env[k])
  )
    throw failure();
  return new CognitoIdentityProviderClient({
    region,
    endpoint: `https://cognito-idp.${region}.amazonaws.com`,
    credentials: fromEnv(),
    maxAttempts: 1,
    requestHandler: {
      connectionTimeout: 500,
      requestTimeout: 2000,
      httpsAgent: new Agent({
        keepAlive: true,
        proxyEnv: {},
        rejectUnauthorized: true,
      }),
    },
  });
}
let client: ReturnType<typeof runtimeClient> | undefined;
// Lazy client initialization keeps import/isolated verification network-free.
export const handler = (value: unknown) =>
  createHandler({
    region: process.env.DEPLOYMENT_REGION ?? '',
    client: {
      send(command, options) {
        client ??= runtimeClient(process.env);
        return client.send(command, options);
      },
    },
  })(value);
