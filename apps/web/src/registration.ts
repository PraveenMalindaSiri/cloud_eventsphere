import {
  CognitoIdentityProviderClient,
  SignUpCommand,
  ConfirmSignUpCommand,
  ResendConfirmationCodeCommand,
} from '@aws-sdk/client-cognito-identity-provider';
import type { PublicAuth } from './auth';
export type AccountType = 'attendee' | 'organiser';
export const accountType = (value: unknown): value is AccountType =>
  value === 'attendee' || value === 'organiser';
export function registrationMessage(error: unknown) {
  const name =
    error && typeof error === 'object' && 'name' in error ? error.name : '';
  switch (name) {
    case 'UsernameExistsException':
      return 'That username already exists. Sign in or confirm the existing account.';
    case 'InvalidPasswordException':
      return 'Use at least 14 characters with uppercase, lowercase, a number and a symbol.';
    case 'InvalidParameterException':
      return 'Check the username, email and required fields. Account type must be Attendee or Organiser.';
    case 'CodeMismatchException':
      return 'The confirmation code did not match. Check it privately and try again.';
    case 'ExpiredCodeException':
      return 'That code expired. Request a new code using Resend confirmation code.';
    case 'LimitExceededException':
    case 'TooManyRequestsException':
      return 'Too many requests. Wait before trying again; no automatic retry was sent.';
    case 'UserNotFoundException':
      return 'Check the username used for registration.';
    case 'UserLambdaValidationException':
    case 'UnexpectedLambdaException':
    case 'InvalidLambdaResponseException':
      return 'Confirmation may have completed, but account access is not ready. Try Sign in; ask the operator to verify access before creating another account.';
    case 'NotAuthorizedException':
      return 'This account may already be confirmed. Try Sign in; contact the operator if access is not ready.';
    default:
      return 'The result could not be confirmed. Check your email or try Sign in before repeating signup. No automatic retry was sent.';
  }
}
type Command =
  SignUpCommand | ConfirmSignUpCommand | ResendConfirmationCodeCommand;
type Sender = {
  send(
    command: Command,
    options: { abortSignal: AbortSignal },
  ): Promise<unknown>;
};
export function registrationClient(config: PublicAuth, injected?: Sender) {
  // These three public operations are unsigned; there is no IAM/identity-pool credential source.
  const client: Sender =
    injected ??
    new CognitoIdentityProviderClient({
      region: config.region,
      endpoint: `https://cognito-idp.${config.region}.amazonaws.com`,
      maxAttempts: 1,
    });
  const send = (command: Command, signal: AbortSignal) =>
    client.send(command, {
      abortSignal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
    });
  return {
    signup(
      username: string,
      email: string,
      password: string,
      role: AccountType,
      signal: AbortSignal,
    ) {
      if (!accountType(role)) throw new Error('Invalid account type');
      return send(
        new SignUpCommand({
          ClientId: config.clientId,
          Username: username,
          Password: password,
          UserAttributes: [
            { Name: 'email', Value: email },
            { Name: 'custom:account_type', Value: role },
          ],
        }),
        signal,
      );
    },
    confirm(username: string, code: string, signal: AbortSignal) {
      return send(
        new ConfirmSignUpCommand({
          ClientId: config.clientId,
          Username: username,
          ConfirmationCode: code,
        }),
        signal,
      );
    },
    resend(username: string, signal: AbortSignal) {
      return send(
        new ResendConfirmationCodeCommand({
          ClientId: config.clientId,
          Username: username,
        }),
        signal,
      );
    },
  };
}
/** Cancels/ignores stale results when the form is left or its mode changes. */
export function registrationRequest() {
  let current: AbortController | undefined;
  return {
    cancel() {
      current?.abort();
      current = undefined;
    },
    async run(
      work: (signal: AbortSignal) => Promise<unknown>,
      result: (error?: unknown) => void,
    ) {
      if (current) return;
      const c = new AbortController();
      current = c;
      try {
        await work(c.signal);
        if (current === c && !c.signal.aborted) result();
      } catch (error) {
        if (current === c && !c.signal.aborted) result(error);
      } finally {
        if (current === c) current = undefined;
      }
    },
  };
}
