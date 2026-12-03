import { useEffect, useRef, useState } from 'react';
import type { Session } from './useSession';
import { isOrganiser } from './auth';
import {
  managementRequest,
  ManagementFailure,
  managementMessage,
  type OwnedEvent,
  type OwnedCapacity,
} from './organiser';
const empty = { title: '', description: '', venue: '', startsAt: '' };
export function OrganiserPanel({ session }: { session: Session }) {
  const [items, setItems] = useState<OwnedEvent[]>([]),
    [cursor, setCursor] = useState<string | null>(null),
    [event, setEvent] = useState<OwnedEvent>(),
    [capacity, setCapacity] = useState<OwnedCapacity>(),
    [fields, setFields] = useState(empty),
    [total, setTotal] = useState(0),
    [state, setState] = useState<'open' | 'closed'>('open'),
    [failure, setFailure] = useState<ManagementFailure>(),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false),
    [blocked, setBlocked] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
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
      active.current = null;
      if (!c.signal.aborted) setBusy(false);
    }
  }
  const request = (
    service: 'catalogue' | 'reservation',
    suffix: string,
    signal: AbortSignal,
    body?: unknown,
    method: 'GET' | 'POST' | 'PUT' = 'GET',
  ) =>
    managementRequest(
      service,
      suffix,
      session.user!.access_token,
      signal,
      body,
      method,
    );
  async function list(signal: AbortSignal, more = false) {
    const r = await request(
      'catalogue',
      more && cursor ? '/?cursor=' + encodeURIComponent(cursor) : '',
      signal,
    );
    setItems((prev) => (more ? [...prev, ...r.items!] : r.items!));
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
    <section aria-label="My events">
      <h2>My events</h2>
      <p>
        Create a draft, configure capacity, then publish. Published metadata
        stays fixed; capacity can change while preserving booked places.
      </p>
      <button disabled={busy} onClick={() => void work((s) => list(s))}>
        Refresh my events
      </button>
      <ul>
        {items.map((e) => (
          <li key={e.eventId}>
            <button
              disabled={busy}
              onClick={() => void work((s) => select(e.eventId, s))}
            >
              {e.title} ({e.publicationStatus})
            </button>
          </li>
        ))}
      </ul>
      {cursor && (
        <button disabled={busy} onClick={() => void work((s) => list(s, true))}>
          More owned events
        </button>
      )}
      <button
        disabled={busy || blocked}
        onClick={() => {
          setEvent(undefined);
          setCapacity(undefined);
          setFields(empty);
          setNotice('New draft');
        }}
      >
        New draft
      </button>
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
              event ? { ...fields, expectedVersion: event.version } : fields,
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
          disabled={
            busy ||
            blocked ||
            event?.publicationStatus === 'published' ||
            event?.version === 0
          }
        >
          <legend>{event ? 'Draft metadata' : 'Create draft'}</legend>
          {(['title', 'description', 'venue', 'startsAt'] as const).map((k) => (
            <label key={k}>
              {k === 'startsAt'
                ? 'Future start time (UTC, e.g. 2027-01-20T10:00:00.000Z)'
                : k}
              <input
                required
                maxLength={
                  k === 'description' ? 2000 : k === 'startsAt' ? 24 : 120
                }
                value={fields[k]}
                onChange={(e) => setFields({ ...fields, [k]: e.target.value })}
              />
            </label>
          ))}
          <button>
            {event ? 'Save draft with expected version' : 'Create owned draft'}
          </button>
        </fieldset>
      </form>
      {event && (
        <>
          <button
            disabled={busy}
            onClick={() => void work((s) => select(event.eventId, s))}
          >
            Refresh selected event and capacity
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
            <fieldset disabled={busy || blocked}>
              <legend>Owned capacity</legend>
              <label>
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
              <label>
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
              <button>Save capacity</button>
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
            Publish ready draft
          </button>
        </>
      )}
      {notice && <p role="status">{notice}</p>}
      {failure && <p role="alert">{managementMessage(failure)}</p>}
      {failure?.kind === 'signin' && (
        <button onClick={() => void session.signIn()}>Sign in again</button>
      )}
    </section>
  );
}
