export const tableName = 'eventsphere-local-catalogue-events';
export const indexName = 'published-by-start';
export const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export type PublicEvent = {
  eventId: string;
  title: string;
  description: string;
  venue: string;
  startsAt: string;
};
export type StoredEvent = PublicEvent & {
  publicationStatus: 'draft' | 'published';
  organiserId: string;
  createdAt: string;
  updatedAt: string;
  listingKey: string;
  version?: number;
};
export type ListingKey = {
  eventId: string;
  publicationStatus: 'published';
  listingKey: string;
};
export type EventPage = { items: PublicEvent[]; nextCursor: string | null };
export interface EventRepository {
  list(limit: number, startKey?: ListingKey): Promise<EventPage>;
  get(eventId: string): Promise<PublicEvent | undefined>;
}
export class CatalogueInputError extends Error {}
export class DependencyUnavailableError extends Error {
  constructor() {
    super('Catalogue temporarily unavailable');
  }
}
export function isUtc(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString() === value
  );
}
const text = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= max;
export function publicEvent(value: unknown): PublicEvent {
  const event = value as Partial<PublicEvent> | null;
  if (
    !event ||
    typeof event !== 'object' ||
    !uuidPattern.test(event.eventId ?? '') ||
    !text(event.title, 120) ||
    !text(event.description, 2000) ||
    !text(event.venue, 120) ||
    !isUtc(event.startsAt)
  )
    throw new DependencyUnavailableError();
  return {
    eventId: event.eventId!,
    title: event.title,
    description: event.description,
    venue: event.venue,
    startsAt: event.startsAt,
  };
}
export function storedEvent(value: unknown): StoredEvent {
  const event = value as Partial<StoredEvent> | null;
  const dto = publicEvent(value);
  if (
    !event ||
    !['draft', 'published'].includes(event.publicationStatus ?? '') ||
    !(
      typeof event.organiserId === 'string' &&
      /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,127}$/.test(event.organiserId)
    ) ||
    (event.version !== undefined &&
      (!Number.isSafeInteger(event.version) || event.version < 1)) ||
    !isUtc(event.createdAt) ||
    !isUtc(event.updatedAt) ||
    event.listingKey !== `${dto.startsAt}#${dto.eventId}`
  )
    throw new DependencyUnavailableError();
  return {
    ...dto,
    publicationStatus: event.publicationStatus!,
    organiserId: event.organiserId!,
    createdAt: event.createdAt,
    updatedAt: event.updatedAt,
    listingKey: event.listingKey,
    ...(event.version === undefined ? {} : { version: event.version }),
  };
}
export function listingKey(value: unknown): ListingKey {
  const key = value as Partial<ListingKey> | null;
  if (
    !key ||
    typeof key !== 'object' ||
    Object.keys(key).sort().join() !== 'eventId,listingKey,publicationStatus' ||
    key.publicationStatus !== 'published' ||
    !uuidPattern.test(key.eventId ?? '') ||
    typeof key.listingKey !== 'string' ||
    key.listingKey.slice(24) !== `#${key.eventId}` ||
    !isUtc(key.listingKey.slice(0, 24))
  )
    throw new CatalogueInputError();
  return key as ListingKey;
}
export function encodeCursor(value: unknown): string {
  return Buffer.from(
    JSON.stringify({ v: 1, scope: indexName, key: listingKey(value) }),
  ).toString('base64url');
}
export function decodeCursor(value: unknown): ListingKey | undefined {
  if (value === undefined) return undefined;
  try {
    if (
      typeof value !== 'string' ||
      value.length < 1 ||
      value.length > 1024 ||
      !/^[\w-]+$/.test(value)
    )
      throw new Error();
    const buffer = Buffer.from(value, 'base64url');
    if (buffer.toString('base64url') !== value) throw new Error();
    const body = JSON.parse(buffer.toString('utf8'));
    if (
      Object.keys(body).sort().join() !== 'key,scope,v' ||
      body.v !== 1 ||
      body.scope !== indexName
    )
      throw new Error();
    return listingKey(body.key);
  } catch {
    throw new CatalogueInputError();
  }
}
export function listInput(query: Record<string, unknown>): {
  limit: number;
  startKey?: ListingKey;
} {
  if (Object.keys(query).some((key) => !['limit', 'cursor'].includes(key)))
    throw new CatalogueInputError();
  if (
    query.limit !== undefined &&
    (typeof query.limit !== 'string' ||
      !/^[1-9]\d?$/.test(query.limit) ||
      Number(query.limit) > 20)
  )
    throw new CatalogueInputError();
  return {
    limit: query.limit === undefined ? 10 : Number(query.limit),
    startKey: decodeCursor(query.cursor),
  };
}
