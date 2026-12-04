import { config } from './config';
import { BookingFailure, parseReceipt, type Receipt } from './booking';
import { fetchEvent, type EventSummary } from './events';
export type BookingPage = { items: Receipt[]; nextCursor: string | null };
export async function fetchBookingHistory(
  access: string,
  cursor: string | null,
  signal: AbortSignal,
): Promise<BookingPage> {
  if (!access) throw new BookingFailure('signin');
  if (cursor !== null && !/^[A-Za-z0-9_-]{1,1024}$/.test(cursor))
    throw new BookingFailure('invalid');
  try {
    const response = await fetch(
      `${config.apiBaseUrl}/api/v1/reservation/reservations${cursor ? '?cursor=' + encodeURIComponent(cursor) : ''}`,
      {
        headers: { Authorization: 'Bearer ' + access },
        signal: AbortSignal.any([signal, AbortSignal.timeout(7000)]),
        cache: 'no-store',
        redirect: 'error',
      },
    );
    if (!response.ok)
      throw new BookingFailure(
        response.status === 401
          ? 'signin'
          : response.status === 403
            ? 'forbidden'
            : 'unavailable',
      );
    const text = await response.text();
    if (text.length > 32768) throw new BookingFailure('invalid');
    const value = JSON.parse(text);
    if (
      !value ||
      Object.keys(value).sort().join() !== 'items,nextCursor' ||
      !Array.isArray(value.items) ||
      value.items.length > 10 ||
      (value.nextCursor !== null &&
        (typeof value.nextCursor !== 'string' ||
          !/^[A-Za-z0-9_-]{1,1024}$/.test(value.nextCursor) ||
          value.nextCursor === cursor))
    )
      throw new BookingFailure('invalid');
    return {
      items: value.items.map((reservation: unknown) =>
        parseReceipt({ reservation }),
      ),
      nextCursor: value.nextCursor,
    };
  } catch (error) {
    if (error instanceof BookingFailure) throw error;
    throw new BookingFailure('unavailable');
  }
}
export type MetadataState = {
  loading: boolean;
  event?: EventSummary;
  failed?: boolean;
};
export type HistoryState = {
  items: Receipt[];
  nextCursor: string | null;
  loading: boolean;
  loaded: boolean;
  error?: string;
  metadata: Record<string, MetadataState>;
};
const initial = (): HistoryState => ({
  items: [],
  nextCursor: null,
  loading: false,
  loaded: false,
  metadata: {},
});
export function mergeBookings(previous: Receipt[], next: Receipt[]) {
  return [
    ...new Map(
      [...previous, ...next].map((r) => [r.reservationId, r]),
    ).values(),
  ].sort(
    (a, b) =>
      b.createdAt.localeCompare(a.createdAt) ||
      a.reservationId.localeCompare(b.reservationId),
  );
}
export function createHistoryStore(
  access: string,
  dependencies = { history: fetchBookingHistory, event: fetchEvent },
) {
  let state = initial(),
    generation = 0,
    stopped = false,
    workers = 0;
  let queue: string[] = [];
  const listeners = new Set<() => void>(),
    active = new Set<AbortController>(),
    metadataRequests = new Map<string, AbortController>(),
    seenCursors = new Set<string>();
  const update = (value: Partial<HistoryState>) => {
    state = { ...state, ...value };
    listeners.forEach((fn) => fn());
  };
  function pump() {
    while (!stopped && workers < 3 && queue.length) {
      const id = queue.shift()!,
        epoch = generation,
        controller = new AbortController();
      metadataRequests.set(id, controller);
      active.add(controller);
      workers++;
      void dependencies
        .event(id, controller.signal)
        .then((event) => {
          if (!stopped && epoch === generation && !controller.signal.aborted)
            update({
              metadata: { ...state.metadata, [id]: { loading: false, event } },
            });
        })
        .catch(() => {
          if (!stopped && epoch === generation && !controller.signal.aborted)
            update({
              metadata: {
                ...state.metadata,
                [id]: { loading: false, failed: true },
              },
            });
        })
        .finally(() => {
          active.delete(controller);
          if (metadataRequests.get(id) === controller)
            metadataRequests.delete(id);
          workers--;
          pump();
        });
    }
  }
  function metadata(ids: string[]) {
    const added: Record<string, MetadataState> = {};
    for (const id of new Set(ids))
      if (
        !state.metadata[id] &&
        !queue.includes(id) &&
        !metadataRequests.has(id)
      ) {
        queue.push(id);
        added[id] = { loading: true };
      }
    if (Object.keys(added).length)
      update({ metadata: { ...state.metadata, ...added } });
    pump();
  }
  async function load(more = false) {
    if (stopped || state.loading || (more && !state.nextCursor)) return;
    if (!more) {
      generation++;
      active.forEach((c) => c.abort());
      queue = [];
      metadataRequests.clear();
      seenCursors.clear();
      update({ ...initial(), loading: true });
    } else update({ loading: true, error: undefined });
    const epoch = generation,
      cursor = more ? state.nextCursor : null,
      controller = new AbortController();
    active.add(controller);
    try {
      const page = await dependencies.history(
        access,
        cursor,
        controller.signal,
      );
      if (stopped || epoch !== generation || controller.signal.aborted) return;
      if (
        page.nextCursor &&
        (page.nextCursor === cursor || seenCursors.has(page.nextCursor))
      )
        throw new BookingFailure('invalid');
      if (cursor) seenCursors.add(cursor);
      update({
        items: mergeBookings(more ? state.items : [], page.items),
        nextCursor: page.nextCursor,
        loading: false,
        loaded: true,
        error: undefined,
      });
      metadata(page.items.map((r) => r.eventId));
    } catch (error) {
      if (!stopped && epoch === generation && !controller.signal.aborted)
        update({
          loading: false,
          error: error instanceof BookingFailure ? error.kind : 'unavailable',
        });
    } finally {
      active.delete(controller);
    }
  }
  return {
    getSnapshot: () => state,
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    start() {
      stopped = false;
      return load();
    },
    stop() {
      stopped = true;
      generation++;
      active.forEach((c) => c.abort());
      queue = [];
      metadataRequests.clear();
      state = initial();
    },
    load,
    retryMetadata(id: string) {
      if (stopped || metadataRequests.has(id) || queue.includes(id)) return;
      const next = { ...state.metadata };
      delete next[id];
      update({ metadata: next });
      metadata([id]);
    },
  };
}
export type HistoryView = 'all' | 'upcoming' | 'past';
export function historyView(
  items: Receipt[],
  metadata: HistoryState['metadata'],
  view: HistoryView,
  now: number,
) {
  const matches: Receipt[] = [],
    unknown: Receipt[] = [];
  for (const booking of items) {
    const startsAt = metadata[booking.eventId]?.event?.startsAt;
    if (!startsAt || !Number.isFinite(Date.parse(startsAt))) {
      unknown.push(booking);
      continue;
    }
    if (
      view === 'all' ||
      (view === 'past'
        ? Date.parse(startsAt) <= now
        : Date.parse(startsAt) > now)
    )
      matches.push(booking);
  }
  return { matches, unknown };
}
