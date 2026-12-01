import { config } from './config.ts';

export type EventSummary = {
  eventId: string;
  title: string;
  description: string;
  venue: string;
  startsAt: string;
};
export type EventPage = { items: EventSummary[]; nextCursor: string | null };
export type EventFailureKind =
  'unavailable' | 'invalid' | 'missing' | 'cancelled';
export class EventFailure extends Error {
  kind: EventFailureKind;
  constructor(kind: EventFailureKind) {
    super(kind);
    this.kind = kind;
  }
}
export function parseEvent(value: unknown): EventSummary {
  const event = value as Partial<EventSummary> | null;
  if (
    !event ||
    typeof event !== 'object' ||
    Object.keys(event).sort().join() !==
      'description,eventId,startsAt,title,venue' ||
    typeof event.eventId !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      event.eventId,
    ) ||
    typeof event.startsAt !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T.*Z$/.test(event.startsAt) ||
    !Number.isFinite(Date.parse(event.startsAt)) ||
    new Date(event.startsAt).toISOString() !== event.startsAt ||
    ![event.title, event.description, event.venue].every(
      (text) => typeof text === 'string' && text.trim().length > 0,
    ) ||
    event.title!.length > 120 ||
    event.description!.length > 2000 ||
    event.venue!.length > 120
  )
    throw new EventFailure('invalid');
  return event as EventSummary;
}
async function read(path: string, signal: AbortSignal): Promise<unknown> {
  try {
    signal.throwIfAborted();
    const response = await fetch(
      `${config.apiBaseUrl}/api/v1/catalogue/events${path}`,
      {
        signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
        cache: 'no-store',
      },
    );
    if (response.status === 404) throw new EventFailure('missing');
    if (!response.ok)
      throw new EventFailure(
        response.status >= 500 ? 'unavailable' : 'invalid',
      );
    return await response.json();
  } catch (error) {
    if (signal.aborted) throw new EventFailure('cancelled');
    if (error instanceof EventFailure) throw error;
    throw new EventFailure(
      error instanceof SyntaxError ? 'invalid' : 'unavailable',
    );
  }
}
export async function fetchEvents(
  cursor: string | undefined,
  signal: AbortSignal,
): Promise<EventPage> {
  const query = new URLSearchParams({
    limit: '3',
    ...(cursor ? { cursor } : {}),
  });
  const value = (await read(`?${query}`, signal)) as Partial<EventPage> | null;
  if (
    !value ||
    !Array.isArray(value.items) ||
    value.items.length > 3 ||
    !(
      value.nextCursor === null ||
      (typeof value.nextCursor === 'string' &&
        /^[\w-]{1,1024}$/.test(value.nextCursor))
    ) ||
    value.nextCursor === cursor
  )
    throw new EventFailure('invalid');
  return { items: value.items.map(parseEvent), nextCursor: value.nextCursor };
}
export async function fetchEvent(
  id: string,
  signal: AbortSignal,
): Promise<EventSummary> {
  const value = (await read(`/${encodeURIComponent(id)}`, signal)) as {
    event?: unknown;
  } | null;
  return parseEvent(value?.event);
}
export function mergeEvents(previous: EventSummary[], next: EventSummary[]) {
  return [
    ...new Map(
      [...previous, ...next].map((event) => [event.eventId, event]),
    ).values(),
  ];
}
