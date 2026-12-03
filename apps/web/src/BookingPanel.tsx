import { useEffect, useState, useRef } from 'react';
import { isAttendee, accessReady } from './auth';
import type { Session } from './useSession';
import { TicketsPanel } from './TicketsPanel';
import {
  BookingFailure,
  newAttempt,
  pendingAttempt,
  rememberAttempt,
  forgetAttempt,
  confirmAttempt,
  retrieveReservation,
  type Attempt,
  type Receipt,
} from './booking';
const message = (error: BookingFailure) =>
  error.kind === 'signin'
    ? 'Sign in again, then retry this same booking.'
    : error.kind === 'forbidden'
      ? 'Attendee access is required.'
      : error.kind === 'conflict'
        ? 'Capacity or idempotency conflict. No new booking was made by this request.'
        : error.kind === 'missing'
          ? 'Reservation not found.'
          : error.uncertain
            ? 'The outcome could not be confirmed. Retry the same operation; do not start another booking.'
            : 'Check the booking details and try again.';
export function AccountControls({ session }: { session: Session }) {
  if (!session.enabled) return null;
  return (
    <section aria-label="Pilot account">
      <p>
        {session.error
          ? 'Sign-in is unavailable. Check the pilot configuration and try again.'
          : !session.ready
            ? 'Loading sign-in state...'
            : session.user
              ? accessReady(session.user)
                ? 'Signed in to the AWS pilot.'
                : 'Access is not ready. Your account has no recognised group yet. Contact the operator to verify attendee access, then sign out and sign in again; do not create another account.'
              : 'Sign in to make or retrieve an attendee reservation.'}
      </p>
      {session.user ? (
        <button className="secondary" onClick={() => void session.signOut()}>
          Sign out
        </button>
      ) : (
        <>
          <button
            className="secondary"
            disabled={!session.ready}
            onClick={() => void session.signIn()}
          >
            Sign in
          </button>
          <button
            className="secondary"
            disabled={!session.ready}
            onClick={() => void session.register()}
          >
            Create account
          </button>
          <p>
            Registration is for attendees only. On the Cognito page, choose Sign
            up and confirm your email, then sign in. Organiser and venue-staff
            accounts are administrator-created.
          </p>
        </>
      )}
    </section>
  );
}
export function BookingPanel({
  eventId,
  session,
  onConfirmed,
}: {
  eventId: string;
  session: Session;
  onConfirmed: () => void;
}) {
  const subject = session.user?.profile.sub;
  const [restored] = useState(() => {
    try {
      return {
        attempt: subject
          ? pendingAttempt(sessionStorage, subject, eventId)
          : undefined,
        failure: undefined as BookingFailure | undefined,
      };
    } catch {
      return {
        attempt: undefined,
        failure: new BookingFailure('invalid', true),
      };
    }
  });
  const [quantity, setQuantity] = useState(restored.attempt?.quantity ?? 1),
    [attempt, setAttempt] = useState<Attempt | undefined>(restored.attempt),
    [receipt, setReceipt] = useState<Receipt>(),
    [failure, setFailure] = useState<BookingFailure | undefined>(
      restored.failure,
    ),
    [pending, setPending] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => {
    return () => active.current?.abort();
  }, []);
  if (!session.enabled) return null;
  if (!session.user)
    return (
      <p>
        Sign in above to reserve places. A reservation is confirmed only after
        the service accepts it.
      </p>
    );
  if (!isAttendee(session.user))
    return <p>This account does not have attendee booking access.</p>;
  async function submit() {
    if (
      pending ||
      active.current ||
      !session.user ||
      session.user.expired ||
      !subject
    )
      return;
    const controller = new AbortController();
    active.current = controller;
    setPending(true);
    setFailure(undefined);
    try {
      const operation =
        attempt ??
        pendingAttempt(sessionStorage, subject!, eventId) ??
        newAttempt(eventId, quantity);
      rememberAttempt(sessionStorage, subject!, operation);
      setAttempt(operation);
      setQuantity(operation.quantity);
      const result = await confirmAttempt(
        operation,
        session.user.access_token,
        controller.signal,
      );
      if (!controller.signal.aborted) {
        forgetAttempt(sessionStorage, subject!, eventId);
        setReceipt(result);
        onConfirmed();
      }
    } catch (error) {
      if (!controller.signal.aborted)
        setFailure(
          error instanceof BookingFailure
            ? error
            : new BookingFailure('unavailable', true),
        );
    } finally {
      active.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }
  return (
    <section aria-label="Attendee booking">
      <h3>Reserve places</h3>
      {receipt ? (
        <>
          <p>Confirmed {receipt.quantity} place(s).</p>
          <p>
            Reservation ID: <code>{receipt.reservationId}</code>
          </p>
          <TicketsPanel
            key={receipt.reservationId}
            reservationId={receipt.reservationId}
            session={session}
          />
          <button
            className="secondary"
            onClick={() => {
              setReceipt(undefined);
              setAttempt(undefined);
              setFailure(undefined);
            }}
          >
            Start another booking
          </button>
        </>
      ) : (
        <>
          <label>
            Quantity{' '}
            <input
              type="number"
              min="1"
              max="10"
              value={quantity}
              disabled={pending || Boolean(attempt)}
              onChange={(event) => setQuantity(Number(event.target.value))}
            />
          </label>
          <button
            disabled={pending || !session.ready}
            onClick={() => void submit()}
          >
            {pending
              ? 'Confirming...'
              : attempt
                ? 'Retry same booking'
                : 'Reserve'}
          </button>
        </>
      )}
      {failure && (
        <>
          <p role="alert">{message(failure)}</p>
          {failure.kind === 'signin' && (
            <button className="secondary" onClick={() => void session.signIn()}>
              Sign in again
            </button>
          )}
          {!failure.uncertain &&
            ['conflict', 'invalid', 'missing'].includes(failure.kind) && (
              <button
                className="secondary"
                onClick={() => {
                  if (subject) forgetAttempt(sessionStorage, subject, eventId);
                  setAttempt(undefined);
                  setFailure(undefined);
                }}
              >
                Change request / new attempt
              </button>
            )}
        </>
      )}
    </section>
  );
}
export function ReservationLookup({ session }: { session: Session }) {
  const [id, setId] = useState(''),
    [receipt, setReceipt] = useState<Receipt>(),
    [failure, setFailure] = useState<BookingFailure>(),
    [pending, setPending] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  if (!session.enabled || !isAttendee(session.user)) return null;
  async function lookup() {
    if (pending || !session.user || session.user.expired) return;
    const controller = new AbortController();
    active.current = controller;
    setPending(true);
    setFailure(undefined);
    setReceipt(undefined);
    try {
      const row = await retrieveReservation(
        id.trim(),
        session.user.access_token,
        controller.signal,
      );
      if (!controller.signal.aborted) setReceipt(row);
    } catch (error) {
      if (!controller.signal.aborted)
        setFailure(
          error instanceof BookingFailure
            ? error
            : new BookingFailure('unavailable'),
        );
    } finally {
      active.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }
  return (
    <section aria-label="Retrieve own reservation">
      <h2>Find your reservation</h2>
      <label>
        Reservation ID{' '}
        <input
          value={id}
          onChange={(event) => setId(event.target.value)}
          disabled={pending}
        />
      </label>
      <button
        className="secondary"
        disabled={pending}
        onClick={() => void lookup()}
      >
        {pending ? 'Looking up...' : 'Retrieve'}
      </button>
      {receipt && (
        <TicketsPanel
          key={receipt.reservationId}
          reservationId={receipt.reservationId}
          session={session}
        />
      )}
      {receipt && (
        <p>
          Confirmed {receipt.quantity} place(s) for event {receipt.eventId}.
          Reservation {receipt.reservationId}.
        </p>
      )}
      {failure && (
        <>
          <p role="alert">{message(failure)}</p>
          {failure.kind === 'signin' && (
            <button className="secondary" onClick={() => void session.signIn()}>
              Sign in again
            </button>
          )}
        </>
      )}
    </section>
  );
}
