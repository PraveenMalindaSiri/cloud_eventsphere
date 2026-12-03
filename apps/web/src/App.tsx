import { WeatherPanel } from './WeatherPanel';
import { useEffect, useState } from 'react';
import { OrganiserPanel } from './OrganiserPanel';
import { StaffEntryPanel } from './StaffEntryPanel';
import HealthDiagnostics from './HealthDiagnostics';
import { useSession } from './useSession';
import {
  AccountControls,
  BookingPanel,
  ReservationLookup,
} from './BookingPanel';
import { fetchAvailability, type Availability } from './availability';
import {
  EventFailure,
  fetchEvent,
  fetchEvents,
  mergeEvents,
  type EventSummary,
  type EventFailureKind,
} from './events';

type ListState = {
  items: EventSummary[];
  nextCursor: string | null;
  loading: boolean;
  error?: EventFailureKind;
};
type DetailState = {
  event?: EventSummary;
  loading: boolean;
  error?: EventFailureKind;
};
const when = (value: string) =>
  new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(new Date(value));
const explanation = (kind?: EventFailureKind) =>
  kind === 'missing'
    ? 'This event is not available. Explore another event from the catalogue.'
    : kind === 'invalid'
      ? 'We could not read the event information. Please try again.'
      : 'The catalogue is temporarily unavailable. Please try again in a moment.';

export default function App() {
  const session = useSession();
  const [list, setList] = useState<ListState>({
    items: [],
    nextCursor: null,
    loading: true,
  });
  const [request, setRequest] = useState<{
    id: number;
    cursor?: string;
    append: boolean;
  }>({ id: 0, append: false });
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<DetailState>({ loading: false });
  const [detailAttempt, setDetailAttempt] = useState(0);
  const [availability, setAvailability] = useState<{
    value?: Availability;
    loading: boolean;
    error?: EventFailureKind;
  }>({ loading: false });
  const [availabilityAttempt, setAvailabilityAttempt] = useState(0);

  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    fetchAvailability(selected, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted)
          setAvailability({ value, loading: false });
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setAvailability({
            loading: false,
            error: error instanceof EventFailure ? error.kind : 'unavailable',
          });
      });
    return () => controller.abort();
  }, [selected, availabilityAttempt]);

  useEffect(() => {
    const current = new AbortController();
    async function load() {
      try {
        const page = await fetchEvents(request.cursor, current.signal);
        if (!current.signal.aborted)
          setList((previous) => ({
            items: request.append
              ? mergeEvents(previous.items, page.items)
              : page.items,
            nextCursor: page.nextCursor,
            loading: false,
          }));
      } catch (error) {
        if (!current.signal.aborted)
          setList((previous) => ({
            ...previous,
            loading: false,
            error: error instanceof EventFailure ? error.kind : 'unavailable',
          }));
      }
    }
    void load();
    return () => current.abort();
  }, [request]);

  useEffect(() => {
    if (!selected) return;
    const current = new AbortController();
    async function load() {
      try {
        const event = await fetchEvent(selected!, current.signal);
        if (!current.signal.aborted) setDetail({ event, loading: false });
      } catch (error) {
        if (!current.signal.aborted)
          setDetail({
            loading: false,
            error: error instanceof EventFailure ? error.kind : 'unavailable',
          });
      }
    }
    void load();
    return () => current.abort();
  }, [selected, detailAttempt]);

  function refresh() {
    setList({ items: [], nextCursor: null, loading: true });
    setRequest((previous) => ({ id: previous.id + 1, append: false }));
  }
  function more() {
    if (!list.nextCursor || list.loading) return;
    setList((previous) => ({ ...previous, loading: true, error: undefined }));
    setRequest((previous) => ({
      id: previous.id + 1,
      cursor: list.nextCursor!,
      append: true,
    }));
  }
  function open(id: string) {
    setDetail({ loading: true });
    setAvailability({ loading: true });
    setSelected(id);
  }
  function back() {
    const id = selected;
    setSelected(null);
    requestAnimationFrame(() => document.getElementById(`open-${id}`)?.focus());
  }

  return (
    <main>
      <nav className="topbar" aria-label="Main">
        <a className="brand" href="#events">
          <span className="brand-mark" aria-hidden="true">
            e
          </span>
          EventSphere
        </a>
        <span className="nav-note">
          A little discovery. A shared experience.
        </span>
      </nav>
      <header className="hero">
        <p className="eyebrow">GOOD COMPANY STARTS HERE</p>
        <h1>
          Find your next
          <br />
          <em>good day.</em>
        </h1>
        <p className="intro">
          Explore upcoming events, from hands-on workshops to evenings out.
          Something new is just around the corner.
        </p>
        <span className="hero-orbit" aria-hidden="true" />
      </header>
      <section id="events" aria-labelledby="events-heading">
        <AccountControls session={session} />
        <OrganiserPanel
          key={
            'organiser:' +
            JSON.stringify([
              session.user?.profile.iss,
              session.user?.profile.aud,
              session.user?.profile.sub,
            ])
          }
          session={session}
        />
        <StaffEntryPanel
          key={JSON.stringify([
            session.user?.profile.iss,
            session.user?.profile.aud,
            session.user?.profile.sub,
          ])}
          session={session}
        />
        {selected ? (
          <>
            <button className="back-link" onClick={back}>
              ← Back to events
            </button>
            <div aria-live="polite" aria-busy={detail.loading}>
              {detail.loading ? (
                <div className="notice">
                  <span className="spinner" aria-hidden="true" />
                  <h2 id="events-heading">Loading event…</h2>
                </div>
              ) : detail.error ? (
                <div className="notice" role="alert">
                  <h2 id="events-heading">
                    {detail.error === 'missing'
                      ? 'Event not found'
                      : 'Unable to load this event'}
                  </h2>
                  <p>{explanation(detail.error)}</p>
                  {detail.error !== 'missing' && (
                    <button
                      onClick={() => {
                        setDetail({ loading: true });
                        setDetailAttempt((attempt) => attempt + 1);
                      }}
                    >
                      Try again
                    </button>
                  )}
                </div>
              ) : (
                detail.event && (
                  <article className="event-detail">
                    <p className="eyebrow">MAKE TIME FOR SOMETHING NEW</p>
                    <h2 id="events-heading">{detail.event.title}</h2>
                    <dl className="event-meta">
                      <div>
                        <dt>When</dt>
                        <dd>
                          <time dateTime={detail.event.startsAt}>
                            {when(detail.event.startsAt)}
                          </time>
                        </dd>
                      </div>
                      <div>
                        <dt>Where</dt>
                        <dd>{detail.event.venue}</dd>
                      </div>
                    </dl>
                    <div className="description">
                      <h3>About this event</h3>
                      <p>{detail.event.description}</p>
                    </div>
                    <section
                      aria-label="Public availability"
                      aria-live="polite"
                      aria-busy={availability.loading}
                    >
                      <h3>Availability</h3>
                      {availability.loading ? (
                        <p>Checking availability...</p>
                      ) : availability.error ? (
                        <>
                          <p>
                            Availability is temporarily unavailable. You can
                            still explore the event details.
                          </p>
                          <button
                            className="secondary"
                            onClick={() => {
                              setAvailability({ loading: true });
                              setAvailabilityAttempt((attempt) => attempt + 1);
                            }}
                          >
                            Retry availability
                          </button>
                        </>
                      ) : availability.value ? (
                        <p>
                          {availability.value.remainingCapacity === 0
                            ? 'Sold out'
                            : `${availability.value.remainingCapacity} of ${availability.value.totalCapacity} places currently available`}
                        </p>
                      ) : null}
                      <p className="time-note">
                        Advisory availability only. Viewing an event does not
                        hold a place.
                      </p>
                    </section>
                    <WeatherPanel
                      key={detail.event.eventId}
                      eventId={detail.event.eventId}
                    />
                    <BookingPanel
                      key={`${detail.event.eventId}:${session.user?.profile.sub ?? 'signed-out'}`}
                      eventId={detail.event.eventId}
                      session={session}
                      onConfirmed={() => {
                        setAvailability({ loading: true });
                        setAvailabilityAttempt((attempt) => attempt + 1);
                      }}
                    />
                  </article>
                )
              )}
            </div>
          </>
        ) : (
          <>
            <div className="section-title">
              <div>
                <p className="eyebrow">YOUR NEXT EXPERIENCE</p>
                <h2 id="events-heading">Coming up</h2>
              </div>
              <button
                className="secondary"
                onClick={refresh}
                disabled={list.loading}
              >
                Refresh events ↻
              </button>
            </div>
            <div aria-live="polite" aria-busy={list.loading}>
              {list.loading && list.items.length === 0 && (
                <div className="notice">
                  <span className="spinner" aria-hidden="true" />
                  <p>Finding your next experience…</p>
                </div>
              )}
              {!list.loading && !list.error && list.items.length === 0 && (
                <div className="notice">
                  <h3>More good days are on the way.</h3>
                  <p>No events are published yet. Check back soon.</p>
                  <button onClick={refresh}>Refresh events</button>
                </div>
              )}
              <div className="event-grid">
                {list.items.map((event, index) => (
                  <article
                    className={`event-card tone-${index % 3}`}
                    key={event.eventId}
                  >
                    <div className="card-accent" aria-hidden="true">
                      <span>
                        {new Intl.DateTimeFormat(undefined, {
                          month: 'short',
                        }).format(new Date(event.startsAt))}
                      </span>
                      <strong>{new Date(event.startsAt).getDate()}</strong>
                      <i />
                    </div>
                    <div className="card-content">
                      <p className="venue">{event.venue}</p>
                      <h3>{event.title}</h3>
                      <time dateTime={event.startsAt}>
                        {when(event.startsAt)}
                      </time>
                      <button
                        id={`open-${event.eventId}`}
                        className="event-link"
                        aria-label={`View ${event.title}`}
                        onClick={() => open(event.eventId)}
                      >
                        View event <span aria-hidden="true">↗</span>
                      </button>
                    </div>
                  </article>
                ))}
              </div>
              {list.error && (
                <div className="notice compact" role="alert">
                  <h3>Unable to load events</h3>
                  <p>{explanation(list.error)}</p>
                  <button
                    onClick={
                      list.items.length && list.nextCursor ? more : refresh
                    }
                  >
                    Try again
                  </button>
                </div>
              )}
              {list.nextCursor && !list.error && (
                <div className="load-more">
                  <button
                    className="secondary"
                    disabled={list.loading}
                    onClick={more}
                  >
                    {list.loading ? 'Loading more…' : 'Load more events ↓'}
                  </button>
                </div>
              )}
            </div>
            <p className="time-note">
              Dates and times are shown in your local timezone.
            </p>
          </>
        )}
      </section>
      <footer>
        <ReservationLookup
          key={session.user?.profile.sub ?? 'signed-out'}
          session={session}
        />
        <p>
          EventSphere <span aria-hidden="true">·</span> Discover what brings us
          together.
        </p>
        <p className="pilot-note">
          Demonstration catalogue with synthetic events.
        </p>
        <HealthDiagnostics />
      </footer>
    </main>
  );
}
