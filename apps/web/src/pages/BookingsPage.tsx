import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { Session } from '../lib/useSession';
import type { Receipt } from '../lib/booking';
import type { Tickets } from '../lib/tickets';
import { ticketUseSummary } from '../lib/tickets';
import { ReservationLookup } from '../components/BookingPanel';
import { TicketsPanel } from '../components/TicketsPanel';
import {
  createHistoryStore,
  historyView,
  type HistoryView,
  type MetadataState,
} from '../lib/bookings';
const when = (value: string) => new Date(value).toLocaleString();
function BookingCard({
  booking,
  metadata,
  retry,
}: {
  booking: Receipt;
  metadata?: MetadataState;
  retry: () => void;
}) {
  return (
    <div className="booking-summary">
      <h2>{metadata?.event?.title ?? 'Confirmed booking'}</h2>
      {metadata?.event ? (
        <p>
          {when(metadata.event.startsAt)} · {metadata.event.venue}
        </p>
      ) : (
        <p>
          {metadata?.loading
            ? 'Loading event details…'
            : 'Event details are unavailable. Your confirmed booking and tickets remain accessible.'}
        </p>
      )}
      {metadata?.failed && (
        <button className="secondary" onClick={retry}>
          Retry event details
        </button>
      )}
      <p>
        {booking.quantity} booked place(s) · Booked {when(booking.createdAt)}
      </p>
      <p>
        Reservation <code>{booking.reservationId}</code>
      </p>
      {!metadata?.event && (
        <p className="field-help">
          Event reference: <code>{booking.eventId}</code>. Event date unknown.
        </p>
      )}
    </div>
  );
}
function BookingTickets({
  booking,
  session,
}: {
  booking: Receipt;
  session: Session;
}) {
  const [open, setOpen] = useState(false),
    [tickets, setTickets] = useState<Tickets>();
  return (
    <>
      <p className="ticket-use-summary">{ticketUseSummary(tickets)}</p>
      <button
        className="secondary"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? 'Hide tickets' : 'View tickets'}
      </button>
      {open && (
        <TicketsPanel
          reservationId={booking.reservationId}
          session={session}
          loadOnOpen
          onLoaded={setTickets}
          expectedEventId={booking.eventId}
          expectedQuantity={booking.quantity}
        />
      )}
    </>
  );
}
export function BookingsPage({
  session,
  recent,
}: {
  session: Session;
  recent?: Receipt;
}) {
  const access = session.user?.access_token ?? '';
  const [now, setNow] = useState(() => Date.now());
  const store = useMemo(() => createHistoryStore(access), [access]);
  const state = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
  const [view, setView] = useState<HistoryView>('all'),
    [lookup, setLookup] = useState(false);
  useEffect(() => {
    void store.start();
    return () => store.stop();
  }, [store]);
  const filtered = historyView(state.items, state.metadata, view, now);
  const card = (b: Receipt) => (
    <article className="panel history-card" key={b.reservationId}>
      <BookingCard
        booking={b}
        metadata={state.metadata[b.eventId]}
        retry={() => store.retryMetadata(b.eventId)}
      />
      <BookingTickets booking={b} session={session} />
    </article>
  );
  return (
    <section className="account-page" aria-labelledby="page-title">
      <p className="eyebrow">YOUR PLACES, YOUR PLANS</p>
      <h1 id="page-title" tabIndex={-1}>
        My bookings &amp; tickets
      </h1>
      <p>
        Your account’s confirmed bookings, newest first. New confirmations can
        take a moment to appear; Refresh checks again.
      </p>
      <p className="field-help">
        Views filter loaded bookings only. Past means the event’s recorded start
        time has passed, not attendance. Recorded ticket use is shown only after
        checking tickets; one used ticket does not mean all places or the
        purchaser attended.
      </p>
      {recent &&
        !state.items.some((b) => b.reservationId === recent.reservationId) && (
          <aside
            className="panel recent-confirmation"
            aria-label="Recent confirmation"
          >
            <h2>Your booking is confirmed</h2>
            <p>
              This receipt may appear in the list after the index catches up. It
              is not a failed booking.
            </p>
            <p>
              {recent.quantity} place(s) · <code>{recent.reservationId}</code>
            </p>
            <BookingTickets booking={recent} session={session} />
          </aside>
        )}
      <div className="action-row history-actions">
        <button
          disabled={state.loading}
          onClick={() => {
            setNow(Date.now());
            void store.load();
          }}
        >
          Refresh bookings
        </button>
        <div className="action-row" aria-label="Filter loaded bookings">
          {(['all', 'upcoming', 'past'] as const).map((v) => (
            <button
              className="secondary"
              key={v}
              aria-pressed={view === v}
              onClick={() => {
                setNow(Date.now());
                setView(v);
              }}
            >
              {v === 'all' ? 'All' : v === 'upcoming' ? 'Upcoming' : 'Past'}
            </button>
          ))}
        </div>
      </div>
      <p role="status">
        {state.loading
          ? 'Loading bookings…'
          : `${state.items.length} booking(s) loaded.`}
      </p>
      {state.error && (
        <p role="alert">
          {state.error === 'signin'
            ? 'Sign in again to load your bookings.'
            : state.error === 'forbidden'
              ? 'Attendee access is required.'
              : 'Bookings could not be loaded. Your confirmations are unchanged; refresh or retry.'}{' '}
          <button
            disabled={state.loading}
            onClick={() =>
              void store.load(Boolean(state.items.length && state.nextCursor))
            }
          >
            Retry bookings
          </button>
          {state.error === 'signin' && (
            <button onClick={() => void session.signIn()}>Sign in again</button>
          )}
        </p>
      )}
      {!state.loading &&
        state.loaded &&
        !state.error &&
        !state.items.length && (
          <p>
            No confirmed bookings are visible yet. A recent confirmation may
            need a brief index update; try Refresh bookings.
          </p>
        )}
      {state.items.length > 0 && filtered.matches.length === 0 && (
        <p>
          No {view === 'all' ? 'dated' : view} bookings among the loaded items.
        </p>
      )}
      <div className="history-list">{filtered.matches.map(card)}</div>
      {filtered.unknown.length > 0 && (
        <section aria-label="Bookings with unknown event dates">
          <h2>Event date unknown</h2>
          <p>
            These loaded bookings remain visible in every view while event
            details are missing or loading.
          </p>
          {filtered.unknown.map(card)}
        </section>
      )}
      {state.nextCursor && (
        <button disabled={state.loading} onClick={() => void store.load(true)}>
          Load more bookings
        </button>
      )}
      <section className="reference-action">
        <button
          className="secondary"
          aria-expanded={lookup}
          onClick={() => setLookup(!lookup)}
        >
          Find by reference
        </button>
        {lookup && <ReservationLookup session={session} />}
      </section>
    </section>
  );
}
