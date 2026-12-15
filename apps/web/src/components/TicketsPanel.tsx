import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchTickets, TicketFailure, type Tickets } from '../lib/tickets';
import type { Session } from '../lib/useSession';
import { TicketQr } from './TicketCode';
export function TicketsPanel({
  reservationId,
  session,
  loadOnOpen = false,
  onLoaded,
  expectedEventId,
  expectedQuantity,
}: {
  reservationId: string;
  session: Session;
  loadOnOpen?: boolean;
  onLoaded?: (tickets: Tickets) => void;
  expectedEventId?: string;
  expectedQuantity?: number;
}) {
  const [tickets, setTickets] = useState<Tickets>(),
    [failure, setFailure] = useState<TicketFailure>(),
    [busy, setBusy] = useState(false),
    active = useRef<AbortController | null>(null);
  const access = session.user?.access_token;
  const check = useCallback(async () => {
    if (active.current || !access) return;
    const request = new AbortController();
    active.current = request;
    setBusy(true);
    setFailure(undefined);
    try {
      const result = await fetchTickets(reservationId, access, request.signal);
      if (
        (expectedEventId && result.eventId !== expectedEventId) ||
        (expectedQuantity !== undefined && result.quantity !== expectedQuantity)
      )
        throw new TicketFailure('invalid');
      if (!request.signal.aborted) {
        setTickets(result);
        onLoaded?.(result);
      }
    } catch (e) {
      if (!request.signal.aborted)
        setFailure(
          e instanceof TicketFailure ? e : new TicketFailure('unavailable'),
        );
    } finally {
      if (active.current === request) active.current = null;
      if (!request.signal.aborted) setBusy(false);
    }
  }, [reservationId, access, expectedEventId, expectedQuantity, onLoaded]);
  useEffect(() => {
    // Start after mount; a superseded StrictMode effect must not send a request.
    let mounted = true;
    if (loadOnOpen)
      void Promise.resolve().then(() => {
        if (mounted) return check();
      });
    return () => {
      mounted = false;
      active.current?.abort();
      active.current = null;
    };
  }, [check, loadOnOpen]);
  if (!session.enabled) return null;
  return (
    <section className="tickets-panel" aria-label="Reservation tickets">
      <button
        className="secondary"
        aria-busy={busy}
        disabled={busy}
        onClick={() => void check()}
      >
        {busy
          ? 'Checking tickets...'
          : loadOnOpen
            ? tickets
              ? 'Refresh tickets'
              : 'Retry tickets'
            : 'Check tickets'}
      </button>
      {tickets && (
        <>
          <p role="status">
            Tickets ready: {tickets.quantity} individual place(s).
          </p>
          <ul className="ticket-list">
            {tickets.tickets.map((t) => (
              <li key={t.ticketId}>
                <div className="ticket-heading">
                  <span>Place {t.sequence}</span>
                  <span className={'ticket-status ' + t.status}>
                    {t.status}
                  </span>
                </div>
                <code>{t.ticketId}</code>
                {t.status === 'used' && (
                  <strong className="used-warning">
                    Used — not valid for another admission
                  </strong>
                )}
                <TicketQr
                  value={{
                    eventId: tickets.eventId,
                    reservationId: tickets.reservationId,
                    ticketId: t.ticketId,
                  }}
                  sequence={t.sequence}
                />
                {t.usedAt && (
                  <span className="ticket-time">
                    Used at {new Date(t.usedAt).toLocaleString()}
                  </span>
                )}
              </li>
            ))}
          </ul>
          <p className="field-help">
            QR codes carry identifiers only. Staff must validate current status
            before admission; a copied code is not proof of ownership.
          </p>
        </>
      )}
      {failure && (
        <p role="status">
          {failure.kind === 'pending'
            ? 'Tickets are not available yet. They may still be processing, or this ticket set may not be accessible. Keep the reservation ID and check again later.'
            : failure.kind === 'signin'
              ? 'Sign in again to check your tickets.'
              : failure.kind === 'forbidden'
                ? 'Attendee access is required.'
                : 'Tickets could not be checked. Your confirmed reservation is unchanged; try again later.'}
        </p>
      )}
      {failure?.kind === 'signin' && (
        <button onClick={() => void session.signIn()}>Sign in again</button>
      )}
    </section>
  );
}
