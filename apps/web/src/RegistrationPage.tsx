import { useEffect, useRef, useState } from 'react';
import { assertApplicationOrigin, publicAuth } from './auth';
import {
  accountType,
  registrationClient,
  registrationMessage,
  registrationRequest,
  type AccountType,
} from './registration';
import type { Session } from './useSession';
import { AppLink } from './AppLink';
export function RegistrationPage({ session }: { session: Session }) {
  const [mode, setMode] = useState<'signup' | 'confirm' | 'done'>('signup'),
    [username, setUsername] = useState(''),
    [email, setEmail] = useState(''),
    [password, setPassword] = useState(''),
    [code, setCode] = useState(''),
    [role, setRole] = useState<AccountType>('attendee'),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [cooldown, setCooldown] = useState(0);
  const request = useRef(registrationRequest());
  useEffect(() => () => request.current.cancel(), []);
  useEffect(() => {
    if (!cooldown) return;
    const timer = window.setTimeout(
      () => setCooldown((v) => Math.max(0, v - 1)),
      1000,
    );
    return () => window.clearTimeout(timer);
  }, [cooldown]);
  function changeMode(next: 'signup' | 'confirm') {
    request.current.cancel();
    setBusy(false);
    setPassword('');
    setCode('');
    setMessage('');
    setMode(next);
  }
  function perform(action: 'signup' | 'confirm' | 'resend') {
    if (busy || (action === 'resend' && cooldown)) return;
    setBusy(true);
    setMessage('');
    if (action === 'resend') setCooldown(60);
    void request.current.run(
      async (signal) => {
        const config = publicAuth(import.meta.env ?? {});
        if (!config) throw new Error();
        assertApplicationOrigin(config, window.location.origin);
        const client = registrationClient(config);
        if (action === 'signup')
          return client.signup(
            username.trim(),
            email.trim(),
            password,
            role,
            signal,
          );
        if (action === 'confirm')
          return client.confirm(username.trim(), code.trim(), signal);
        return client.resend(username.trim(), signal);
      },
      (error) => {
        setBusy(false);
        setPassword('');
        if (error) {
          setMessage(registrationMessage(error));
          return;
        }
        if (action === 'signup') {
          setMode('confirm');
          setEmail('');
          setCooldown(60);
          setMessage(
            'Signup submitted. Enter the code from your email privately.',
          );
        } else if (action === 'confirm') {
          setMode('done');
          setCode('');
          setEmail('');
          setMessage(
            'Email confirmed. Sign in to load your verified account access.',
          );
        } else
          setMessage(
            'Confirmation code requested. Check your email privately.',
          );
      },
    );
  }
  if (!session.enabled)
    return (
      <section className="panel">
        <h1 id="page-title" tabIndex={-1}>
          Registration unavailable
        </h1>
        <p>
          Self-registration requires the configured AWS pilot. Local services
          remain available without this flow.
        </p>
      </section>
    );
  if (session.user)
    return (
      <section className="panel">
        <h1 id="page-title" tabIndex={-1}>
          Your account
        </h1>
        <p>Sign out before creating a separate synthetic account.</p>
        <AppLink href="/">Home</AppLink>
      </section>
    );
  return (
    <section className="panel registration-page">
      <p className="eyebrow">JOIN THE EXPERIENCE</p>
      <h1 id="page-title" tabIndex={-1}>
        {mode === 'done'
          ? 'Ready to sign in'
          : mode === 'confirm'
            ? 'Confirm your email'
            : 'Create account'}
      </h1>
      <p>
        Attendee and organiser signup are available for this synthetic-data
        pilot. Venue staff are created by the operator.
      </p>
      {mode !== 'done' && (
        <form
          className="form-stack"
          onSubmit={(e) => {
            e.preventDefault();
            perform(mode);
          }}
        >
          <label className="field">
            Synthetic username
            <input
              required
              maxLength={128}
              autoComplete="username"
              value={username}
              disabled={busy}
              onChange={(e) => setUsername(e.target.value)}
            />
          </label>
          {mode === 'signup' ? (
            <>
              <label className="field">
                Email you control
                <input
                  type="email"
                  required
                  maxLength={2048}
                  autoComplete="email"
                  value={email}
                  disabled={busy}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
              <label className="field">
                Password
                <input
                  type="password"
                  required
                  minLength={14}
                  maxLength={256}
                  autoComplete="new-password"
                  value={password}
                  disabled={busy}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-describedby="password-help"
                />
              </label>
              <p id="password-help" className="field-help">
                At least 14 characters with uppercase, lowercase, a number and a
                symbol. Cognito checks the password policy.
              </p>
              <fieldset disabled={busy}>
                <legend>Account type</legend>
                {(['attendee', 'organiser'] as const).map((value) => (
                  <label className="role-choice" key={value}>
                    <input
                      type="radio"
                      name="account-type"
                      value={value}
                      checked={role === value}
                      onChange={(e) => {
                        if (accountType(e.target.value))
                          setRole(e.target.value);
                      }}
                    />
                    {value === 'attendee'
                      ? 'Attendee — book places and view your tickets'
                      : 'Organiser — create and manage your own events'}
                  </label>
                ))}
              </fieldset>
            </>
          ) : (
            <>
              <p>
                Enter the username you registered and the email code. After a
                refresh, choose “Confirm existing signup” and re-enter them.
                Nothing is restored from browser storage.
              </p>
              <label className="field">
                Confirmation code
                <input
                  required
                  maxLength={2048}
                  autoComplete="one-time-code"
                  value={code}
                  disabled={busy}
                  onChange={(e) => setCode(e.target.value)}
                />
              </label>
            </>
          )}
          <div className="action-row">
            <button disabled={busy} aria-busy={busy}>
              {busy
                ? 'Please wait…'
                : mode === 'signup'
                  ? 'Create account'
                  : 'Confirm email'}
            </button>
            {mode === 'confirm' && (
              <button
                type="button"
                className="secondary"
                disabled={busy || cooldown > 0 || !username.trim()}
                onClick={() => perform('resend')}
              >
                {cooldown
                  ? `Resend available in ${cooldown}s`
                  : 'Resend confirmation code'}
              </button>
            )}
          </div>
        </form>
      )}
      {message && (
        <p className="form-status" role="status">
          {message}
        </p>
      )}
      <div className="action-row registration-links">
        {mode !== 'done' && (
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => changeMode(mode === 'signup' ? 'confirm' : 'signup')}
          >
            {mode === 'signup' ? 'Confirm existing signup' : 'Back to signup'}
          </button>
        )}
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={() =>
            void session.signIn(
              role === 'organiser' ? '/organiser' : '/my-bookings',
            )
          }
        >
          Sign in
        </button>
        <AppLink href="/">Cancel / Home</AppLink>
      </div>
    </section>
  );
}
