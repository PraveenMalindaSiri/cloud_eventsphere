import { useEffect, useRef, useState } from 'react';
import { fetchTickets, TicketFailure, type Tickets } from './tickets';
import type { Session } from './useSession';
export function TicketsPanel({
  reservationId,
  session,
}: {
  reservationId: string;
  session: Session;
}) {
  const [tickets, setTickets] = useState<Tickets>(),
    [failure, setFailure] = useState<TicketFailure>(),
    [busy, setBusy] = useState(false),
    active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  async function check() {
    if (active.current || !session.user) return;
    const request = new AbortController();
    active.current = request;
    setBusy(true);
    setFailure(undefined);
    try {
      const result = await fetchTickets(
        reservationId,
        session.user.access_token,
        request.signal,
      );
      if (!request.signal.aborted) setTickets(result);
    } catch (e) {
      if (!request.signal.aborted)
        setFailure(
          e instanceof TicketFailure ? e : new TicketFailure('unavailable'),
        );
    } finally {
      active.current = null;
      if (!request.signal.aborted) setBusy(false);
    }
  }
  if (!session.enabled) return null;
  return (
    <section className="tickets-panel" aria-label="Reservation tickets">
      <button
        className="secondary"
        aria-busy={busy}
        disabled={busy}
        onClick={() => void check()}
      >
        {busy ? 'Checking tickets...' : 'Check tickets'}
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
                {t.usedAt && (
                  <span className="ticket-time">
                    Used at {new Date(t.usedAt).toLocaleString()}
                  </span>
                )}
              </li>
            ))}
          </ul>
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
