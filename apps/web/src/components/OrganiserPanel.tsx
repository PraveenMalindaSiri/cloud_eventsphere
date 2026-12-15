import { useEffect, useRef, useState, useId } from 'react';
import type { Session } from '../lib/useSession';
import { isOrganiser } from '../lib/auth';
import { browserRouter } from '../lib/router';
import { organiserChanges, mergeOwned } from '../lib/organiserChanges';
import {
  managementRequest,
  ownedListSuffix,
  ManagementFailure,
  managementMessage,
  type OwnedEvent,
  type OwnedCapacity,
} from '../lib/organiser';
import { OwnedEventDates } from './OwnedEventDates';
const empty = { title: '', description: '', venue: '', startsAt: '' };
export function OrganiserPanel({ session }: { session: Session }) {
  const startsAtHint = useId();
  const [items, setItems] = useState<OwnedEvent[]>([]),
    [cursor, setCursor] = useState<string | null>(null),
    [event, setEvent] = useState<OwnedEvent>(),
    [capacity, setCapacity] = useState<OwnedCapacity>(),
    [fields, setFields] = useState(empty),
    [total, setTotal] = useState(0),
    [state, setState] = useState<'open' | 'closed'>('open'),
    [failure, setFailure] = useState<ManagementFailure>(),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(true),
    [blocked, setBlocked] = useState(false);
  const active = useRef<AbortController | null>(null);
  const access = session.user?.access_token;
  const allowed = session.enabled && session.ready && isOrganiser(session.user);
  const dirty = organiserChanges(event, capacity, fields, total, state);
  const discard = () =>
    !dirty || window.confirm('Discard your unsaved event or capacity changes?');
  useEffect(() => {
    if (!allowed || !access) return;
    const c = new AbortController();
    active.current = c;
    void managementRequest('catalogue', ownedListSuffix(null), access, c.signal)
      .then((r) => {
        if (!c.signal.aborted) {
          setItems(mergeOwned([], r.items!));
          setCursor(r.nextCursor ?? null);
        }
      })
      .catch((e) => {
        if (!c.signal.aborted)
          setFailure(
            e instanceof ManagementFailure
              ? e
              : new ManagementFailure('unavailable'),
          );
      })
      .finally(() => {
        if (active.current === c) active.current = null;
        if (!c.signal.aborted) setBusy(false);
      });
    return () => {
      active.current?.abort();
      active.current = null;
    };
  }, [allowed, access]);
  useEffect(() => {
    if (!allowed || !dirty) return;
    const remove = browserRouter().setGuard(() =>
      window.confirm('Discard your unsaved event or capacity changes?'),
    );
    const unload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', unload);
    return () => {
      remove();
      window.removeEventListener('beforeunload', unload);
    };
  }, [allowed, dirty]);
  if (!session.enabled || !isOrganiser(session.user)) return null;
  async function work(action: (signal: AbortSignal) => Promise<void>) {
    if (active.current || !session.user) return;
    const c = new AbortController();
    active.current = c;
    setBusy(true);
    setFailure(undefined);
    setNotice('');
    try {
      await action(c.signal);
    } catch (e) {
      if (!c.signal.aborted) {
        const error =
          e instanceof ManagementFailure
            ? e
            : new ManagementFailure('unavailable', true);
        setFailure(error);
        if (error.uncertain || error.kind === 'conflict') setBlocked(true);
      }
    } finally {
      if (active.current === c) active.current = null;
      if (!c.signal.aborted) setBusy(false);
    }
  }
  const request = async (
    service: 'catalogue' | 'reservation',
    suffix: string,
    signal: AbortSignal,
    body?: unknown,
    method: 'GET' | 'POST' | 'PUT' = 'GET',
  ) => {
    const result = await managementRequest(
      service,
      suffix,
      session.user!.access_token,
      signal,
      body,
      method,
    );
    signal.throwIfAborted();
    return result;
  };
  async function list(signal: AbortSignal, more = false) {
    const r = await request(
      'catalogue',
      ownedListSuffix(more ? cursor : null),
      signal,
    );
    setItems((prev) => mergeOwned(more ? prev : [], r.items!));
    setCursor(r.nextCursor ?? null);
    if (!event) setBlocked(false);
  }
  async function select(id: string, signal: AbortSignal) {
    setBlocked(true);
    setCapacity(undefined);
    const r = await request('catalogue', '/' + id, signal),
      e = r.event!;
    setEvent(e);
    setFields({
      title: e.title,
      description: e.description,
      venue: e.venue,
      startsAt: e.startsAt,
    });
    try {
      const c = (await request('reservation', '/' + id + '/capacity', signal))
        .capacity!;
      setCapacity(c);
      setTotal(c.totalCapacity);
      setState(c.state);
    } catch (e) {
      if (e instanceof ManagementFailure && e.kind === 'missing') {
        setCapacity(undefined);
        setTotal(0);
        setState('open');
      } else throw e;
    }
    setBlocked(false);
  }
  return (
    <section className="panel organiser-panel" aria-label="My events">
      <h2>My events</h2>
      <p>
        Create a draft, configure capacity, then publish. Published metadata
        stays fixed; capacity can change while preserving booked places.
      </p>
      <div className="action-row">
        <button
          disabled={busy || blocked}
          onClick={() => {
            if (!discard()) return;
            setEvent(undefined);
            setCapacity(undefined);
            setFields(empty);
            setTotal(0);
            setState('open');
            setNotice('New draft');
          }}
        >
          Create event
        </button>
        <button
          className="secondary"
          disabled={busy}
          onClick={() => void work((s) => list(s))}
        >
          Refresh my events
        </button>
      </div>
      {busy && <p role="status">Loading or saving owned event information…</p>}
      {!busy && !failure && !items.length && (
        <p>No owned events yet. Create your first draft below.</p>
      )}
      <div className="organiser-layout">
        <div className="owned-list">
          <ul className="owned-events">
            {items.map((e) => (
              <li key={e.eventId}>
                <button
                  disabled={busy}
                  aria-pressed={event?.eventId === e.eventId}
                  onClick={() => {
                    if (discard()) void work((s) => select(e.eventId, s));
                  }}
                >
                  <strong>{e.title}</strong>
                  <OwnedEventDates
                    startsAt={e.startsAt}
                    createdAt={e.createdAt}
                  />
                  <span>{e.publicationStatus}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="action-row">
            {cursor && (
              <button
                disabled={busy}
                onClick={() => void work((s) => list(s, true))}
              >
                More owned events
              </button>
            )}
          </div>
        </div>
        <div className="owned-editor">
          <h3>{event ? 'Selected event' : 'New draft'}</h3>
          {dirty && <p className="field-help">You have unsaved changes.</p>}
          {event && (
            <p>
              Event ID: <code>{event.eventId}</code>. {event.publicationStatus};
              version {event.version}.
            </p>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void work(async (s) => {
                const r = await request(
                  'catalogue',
                  event ? '/' + event.eventId : '',
                  s,
                  event
                    ? { ...fields, expectedVersion: event.version }
                    : fields,
                  event ? 'PUT' : 'POST',
                );
                setEvent(r.event!);
                setNotice(
                  'Draft saved. Configure owned capacity before publishing.',
                );
                await list(s);
              });
            }}
          >
            <fieldset
              className="form-grid"
              disabled={
                busy ||
                blocked ||
                event?.publicationStatus === 'published' ||
                event?.version === 0
              }
            >
              <legend>{event ? 'Draft metadata' : 'Create draft'}</legend>
              {(['title', 'description', 'venue', 'startsAt'] as const).map(
                (k) => (
                  <div
                    className={
                      'field' +
                      (k === 'description' || k === 'title'
                        ? ' field-wide'
                        : '')
                    }
                    key={k}
                  >
                    <label htmlFor={`${startsAtHint}-${k}`}>
                      {k === 'startsAt'
                        ? 'Event starts (UTC)'
                        : k === 'title'
                          ? 'Title'
                          : k === 'description'
                            ? 'Description'
                            : 'Venue'}
                    </label>
                    {k === 'description' ? (
                      <textarea
                        id={`${startsAtHint}-${k}`}
                        required
                        rows={4}
                        maxLength={2000}
                        value={fields[k]}
                        onChange={(e) =>
                          setFields({ ...fields, [k]: e.target.value })
                        }
                      />
                    ) : (
                      <input
                        id={`${startsAtHint}-${k}`}
                        required
                        maxLength={k === 'startsAt' ? 24 : 120}
                        value={fields[k]}
                        onChange={(e) =>
                          setFields({ ...fields, [k]: e.target.value })
                        }
                        aria-describedby={
                          k === 'startsAt' ? startsAtHint : undefined
                        }
                      />
                    )}
                    {k === 'startsAt' && (
                      <span className="field-help" id={startsAtHint}>
                        Scheduled start, not creation time. Use exact UTC, e.g.
                        2027-01-20T10:00:00.000Z. Cards show your browser
                        timezone and exact UTC on hover.
                      </span>
                    )}
                  </div>
                ),
              )}
              <div className="action-row field-wide">
                <button aria-busy={busy}>
                  {event ? 'Save draft' : 'Create draft'}
                </button>
              </div>
            </fieldset>
          </form>
          {event && (
            <>
              <button
                disabled={busy}
                onClick={() => {
                  if (discard()) void work((s) => select(event.eventId, s));
                }}
              >
                Refresh event and capacity
              </button>
              <p>
                {capacity
                  ? `Capacity ${capacity.remainingCapacity} available / ${capacity.totalCapacity} total; ${capacity.state}; configuration version ${capacity.configurationVersion}.`
                  : 'Owned capacity is not configured. Initial version is 0.'}
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void work(async (s) => {
                    const c = (
                      await request(
                        'reservation',
                        '/' + event.eventId + '/capacity',
                        s,
                        {
                          totalCapacity: total,
                          state,
                          expectedVersion: capacity?.configurationVersion ?? 0,
                        },
                        'PUT',
                      )
                    ).capacity!;
                    setCapacity(c);
                    setNotice('Capacity saved. Booked places were preserved.');
                  });
                }}
              >
                <fieldset className="form-grid" disabled={busy || blocked}>
                  <legend>Owned capacity</legend>
                  <label className="field">
                    Total places
                    <input
                      type="number"
                      min="0"
                      max="1000000"
                      required
                      value={total}
                      onChange={(e) => setTotal(Number(e.target.value))}
                    />
                  </label>
                  <label className="field">
                    State
                    <select
                      value={state}
                      onChange={(e) =>
                        setState(e.target.value as 'open' | 'closed')
                      }
                    >
                      <option value="open">Open</option>
                      <option value="closed">Closed</option>
                    </select>
                  </label>
                  <div className="action-row field-wide">
                    <button aria-busy={busy}>Save capacity</button>
                  </div>
                </fieldset>
              </form>
              <button
                disabled={
                  busy ||
                  blocked ||
                  event.publicationStatus === 'published' ||
                  !capacity ||
                  capacity.state !== 'open' ||
                  capacity.totalCapacity < 1
                }
                onClick={() =>
                  void work(async (s) => {
                    const e = (
                      await request(
                        'catalogue',
                        '/' + event.eventId + '/publish',
                        s,
                        { expectedVersion: event.version },
                        'POST',
                      )
                    ).event!;
                    setEvent(e);
                    setNotice(
                      'Published. Capacity readiness was checked at publication time.',
                    );
                    await list(s);
                  })
                }
              >
                Publish event
              </button>
            </>
          )}
        </div>
      </div>
      {notice && (
        <p className="form-status" role="status">
          {notice}
        </p>
      )}
      {failure && (
        <p className="form-status" role="alert">
          {managementMessage(failure)}
        </p>
      )}
      {failure?.kind === 'signin' && (
        <button onClick={() => void session.signIn()}>Sign in again</button>
      )}
    </section>
  );
}
