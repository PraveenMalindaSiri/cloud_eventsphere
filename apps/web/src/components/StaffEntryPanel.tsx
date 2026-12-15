import { useEffect, useRef, useState } from 'react';
import { isStaff } from '../lib/auth';
import type { Session } from '../lib/useSession';
import { TicketScanner } from './TicketScanner';
import {
  entryAttempt,
  entryMessage,
  EntryFailure,
  forgetEntry,
  rememberEntry,
  restoreEntry,
  validateEntry,
  type EntryAttempt,
  type EntryReceipt,
} from '../lib/entry';
export function StaffEntryPanel({ session }: { session: Session }) {
  if (!session.enabled || !isStaff(session.user)) return null;
  return (
    <StaffSession
      key={JSON.stringify([
        session.user?.profile.iss,
        session.user?.profile.aud,
        session.user?.profile.sub,
        session.user?.access_token,
      ])}
      session={session}
    />
  );
}
function StaffSession({ session }: { session: Session }) {
  const identity = JSON.stringify([
    session.user?.profile.iss,
    session.user?.profile.aud,
    session.user?.profile.sub,
  ]);
  const [restored] = useState(() => {
    try {
      return {
        attempt: restoreEntry(sessionStorage, identity),
        blocked: false,
      };
    } catch {
      return { attempt: undefined, blocked: true };
    }
  });
  const [attempt, setAttempt] = useState<EntryAttempt | undefined>(
    restored.attempt,
  );
  const [eventId, setEvent] = useState(attempt?.eventId ?? ''),
    [reservationId, setReservation] = useState(attempt?.reservationId ?? ''),
    [ticketId, setTicket] = useState(attempt?.ticketId ?? '');
  const [receipt, setReceipt] = useState<EntryReceipt>(),
    [failure, setFailure] = useState<EntryFailure>(),
    [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  if (!session.enabled || !isStaff(session.user)) return null;
  async function submit() {
    if (active.current || !session.user || restored.blocked) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setReceipt(undefined);
    setFailure(undefined);
    try {
      const a =
        attempt ??
        entryAttempt(eventId.trim(), reservationId.trim(), ticketId.trim());
      rememberEntry(sessionStorage, identity, a);
      setAttempt(a);
      const result = await validateEntry(
        a,
        session.user.access_token,
        controller.signal,
      );
      forgetEntry(sessionStorage, identity);
      if (!controller.signal.aborted) {
        setReceipt(result);
        setAttempt(undefined);
      }
    } catch (e) {
      const error =
        e instanceof EntryFailure ? e : new EntryFailure('unavailable', true);
      if (!error.uncertain) {
        forgetEntry(sessionStorage, identity);
        setAttempt(undefined);
      }
      if (!controller.signal.aborted) setFailure(error);
    } finally {
      active.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <section className="panel staff-panel" aria-label="Staff ticket entry">
      <h2>Staff ticket entry</h2>
      <p>
        Enter the selected event, reservation and individual ticket identifiers.
      </p>
      {restored.blocked && (
        <p role="alert">
          Saved entry operation could not be read. Entry is blocked; ask for
          support before another attempt.
        </p>
      )}
      <TicketScanner
        disabled={busy || !!attempt || restored.blocked}
        onScan={(value) => {
          if (active.current || attempt || restored.blocked) return;
          setEvent(value.eventId);
          setReservation(value.reservationId);
          setTicket(value.ticketId);
          setReceipt(undefined);
          setFailure(undefined);
        }}
      />
      <form
        className="form-stack"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <label className="field">
          Event ID
          <input
            required
            value={eventId}
            disabled={busy || !!attempt}
            onChange={(e) => setEvent(e.target.value)}
          />
        </label>
        <label className="field">
          Reservation ID
          <input
            required
            value={reservationId}
            disabled={busy || !!attempt}
            onChange={(e) => setReservation(e.target.value)}
          />
        </label>
        <label className="field">
          Individual ticket ID
          <input
            required
            value={ticketId}
            disabled={busy || !!attempt}
            onChange={(e) => setTicket(e.target.value)}
          />
        </label>
        <div className="action-row">
          <button aria-busy={busy} disabled={busy || restored.blocked}>
            {busy
              ? 'Validating...'
              : attempt
                ? 'Retry same entry operation'
                : 'Validate new entry'}
          </button>
        </div>
      </form>
      {receipt && (
        <p
          className={
            'form-status ' + (receipt.replayed ? 'warning' : 'success')
          }
          role="status"
        >
          {receipt.replayed
            ? 'Entry was previously recorded. This receipt is not a new admission.'
            : 'Accepted. Admit this individual ticket once.'}{' '}
          Recorded at {new Date(receipt.acceptedAt).toLocaleString()}.
        </p>
      )}
      {failure && (
        <p className="form-status" role="status">
          {entryMessage(failure)}
        </p>
      )}
      {failure?.kind === 'signin' && (
        <button onClick={() => void session.signIn()}>Sign in again</button>
      )}
    </section>
  );
}
