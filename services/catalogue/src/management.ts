import { randomUUID } from 'node:crypto';
import {
  publicEvent,
  storedEvent,
  isUtc,
  uuidPattern,
  type StoredEvent,
} from './events.js';
export type Principal = { subject: string; groups?: string[] };
export class ManagementError extends Error {
  constructor(
    public code:
      | 'BAD_REQUEST'
      | 'UNAUTHENTICATED'
      | 'FORBIDDEN'
      | 'NOT_FOUND'
      | 'VERSION_CONFLICT'
      | 'NOT_READY'
      | 'DEPENDENCY_UNAVAILABLE',
  ) {
    super(code);
  }
}
export const unavailable = () => new ManagementError('DEPENDENCY_UNAVAILABLE');
export const subjectValid = (v: unknown): v is string =>
  typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,127}$/.test(v);
export function organiser(p: Principal) {
  if (!p || !subjectValid(p.subject) || !p.groups?.includes('organiser'))
    throw new ManagementError('FORBIDDEN');
  return p.subject;
}
export const ownedDto = (r: StoredEvent) => ({
  ...publicEvent(r),
  publicationStatus: r.publicationStatus,
  version: r.version ?? 0,
  createdAt: r.createdAt,
  updatedAt: r.updatedAt,
});
export const ownerIndex = 'organiser-by-start';
export type OwnerKey = {
  eventId: string;
  organiserId: string;
  listingKey: string;
};
export function ownerKey(v: unknown, owner: string): OwnerKey {
  const k = v as OwnerKey;
  if (
    !k ||
    Object.keys(k).sort().join() !== 'eventId,listingKey,organiserId' ||
    k.organiserId !== owner ||
    !uuidPattern.test(k.eventId) ||
    typeof k.listingKey !== 'string' ||
    !isUtc(k.listingKey.slice(0, 24)) ||
    k.listingKey.slice(24) !== '#' + k.eventId
  )
    throw new ManagementError('BAD_REQUEST');
  return k;
}
export const ownerCursor = (k: unknown, owner: string) =>
  Buffer.from(
    JSON.stringify({ v: 1, scope: ownerIndex, owner, key: ownerKey(k, owner) }),
  ).toString('base64url');
export function ownerListInput(q: Record<string, unknown>, owner: string) {
  if (
    Object.keys(q).some((k) => !['limit', 'cursor'].includes(k)) ||
    (q.limit !== undefined &&
      (typeof q.limit !== 'string' ||
        !/^[1-9]\d?$/.test(q.limit) ||
        Number(q.limit) > 20))
  )
    throw new ManagementError('BAD_REQUEST');
  let startKey: OwnerKey | undefined;
  if (q.cursor !== undefined)
    try {
      if (
        typeof q.cursor !== 'string' ||
        q.cursor.length > 1024 ||
        !/^[\w-]+$/.test(q.cursor)
      )
        throw Error();
      const b = Buffer.from(q.cursor, 'base64url');
      if (b.toString('base64url') !== q.cursor) throw Error();
      const c = JSON.parse(b.toString());
      if (
        Object.keys(c).sort().join() !== 'key,owner,scope,v' ||
        c.v !== 1 ||
        c.scope !== ownerIndex ||
        c.owner !== owner
      )
        throw Error();
      startKey = ownerKey(c.key, owner);
    } catch {
      throw new ManagementError('BAD_REQUEST');
    }
  return { limit: q.limit === undefined ? 10 : Number(q.limit), startKey };
}
export interface ManagementStore {
  read(id: string, signal: AbortSignal): Promise<unknown>;
  list(
    owner: string,
    limit: number,
    key?: OwnerKey,
  ): Promise<{ items: unknown[]; key?: unknown }>;
  insert(row: StoredEvent, signal: AbortSignal): Promise<void>;
  edit(
    old: StoredEvent,
    fields: Partial<StoredEvent>,
    signal: AbortSignal,
  ): Promise<unknown>;
}
export type ReadyCapacity = {
  eventId: string;
  totalCapacity: number;
  remainingCapacity: number;
  state: 'open' | 'closed';
  configurationVersion: number;
  createdAt: string;
  updatedAt: string;
};
export interface Readiness {
  get(
    id: string,
    authorization: string,
    signal: AbortSignal,
  ): Promise<ReadyCapacity | undefined>;
}
export function metadata(input: unknown, now: Date, withVersion = false) {
  const b = input as Record<string, unknown>;
  if (
    !b ||
    Array.isArray(b) ||
    Object.keys(b).sort().join() !==
      (withVersion
        ? 'description,expectedVersion,startsAt,title,venue'
        : 'description,startsAt,title,venue') ||
    typeof b.title !== 'string' ||
    !b.title.trim() ||
    b.title.length > 120 ||
    typeof b.description !== 'string' ||
    !b.description.trim() ||
    b.description.length > 2000 ||
    typeof b.venue !== 'string' ||
    !b.venue.trim() ||
    b.venue.length > 120 ||
    !isUtc(b.startsAt) ||
    Date.parse(b.startsAt) <= now.getTime() ||
    (withVersion &&
      (!Number.isSafeInteger(b.expectedVersion) ||
        Number(b.expectedVersion) < 1 ||
        Number(b.expectedVersion) >= Number.MAX_SAFE_INTEGER))
  )
    throw new ManagementError('BAD_REQUEST');
  return {
    title: b.title,
    description: b.description,
    venue: b.venue,
    startsAt: b.startsAt,
  };
}
export function createManagement({
  store,
  readiness,
  clock = () => new Date(),
  id = () => randomUUID(),
}: {
  store: ManagementStore;
  readiness: Readiness;
  clock?: () => Date;
  id?: () => string;
}) {
  const own = async (
    p: Principal,
    value: string,
    signal = AbortSignal.timeout(3000),
  ) => {
    const owner = organiser(p);
    if (!uuidPattern.test(value)) throw new ManagementError('BAD_REQUEST');
    const r = await store.read(value.toLowerCase(), signal);
    if (!r) throw new ManagementError('NOT_FOUND');
    const row = storedEvent(r);
    if (row.organiserId !== owner) throw new ManagementError('NOT_FOUND');
    return row;
  };
  return {
    own,
    async list(p: Principal, q: Record<string, unknown>) {
      const owner = organiser(p),
        i = ownerListInput(q, owner),
        result = await store.list(owner, i.limit, i.startKey);
      return {
        items: result.items.map((v) => {
          const r = storedEvent(v);
          if (r.organiserId !== owner) throw unavailable();
          return ownedDto(r);
        }),
        nextCursor: result.key ? ownerCursor(result.key, owner) : null,
      };
    },
    async create(p: Principal, b: unknown) {
      const owner = organiser(p),
        now = clock(),
        fields = metadata(b, now),
        eventId = id();
      const r: StoredEvent = {
        ...fields,
        eventId,
        organiserId: owner,
        publicationStatus: 'draft',
        version: 1,
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
        listingKey: fields.startsAt + '#' + eventId,
      };
      await store.insert(r, AbortSignal.timeout(3000));
      return r;
    },
    async edit(p: Principal, eventId: string, b: unknown) {
      organiser(p);
      const fields = metadata(b, clock(), true),
        row = await own(p, eventId);
      if (
        row.publicationStatus !== 'draft' ||
        !row.version ||
        row.version !== (b as { expectedVersion: number }).expectedVersion
      )
        throw new ManagementError('VERSION_CONFLICT');
      return storedEvent(
        await store.edit(
          row,
          {
            ...fields,
            listingKey: fields.startsAt + '#' + row.eventId,
            updatedAt: clock().toISOString(),
          },
          AbortSignal.timeout(3000),
        ),
      );
    },
    async publish(
      p: Principal,
      eventId: string,
      b: unknown,
      authorization: string,
    ) {
      organiser(p);
      const input = b as { expectedVersion: number };
      if (
        !input ||
        Object.keys(input).join() !== 'expectedVersion' ||
        !Number.isSafeInteger(input.expectedVersion) ||
        input.expectedVersion < 1 ||
        input.expectedVersion >= Number.MAX_SAFE_INTEGER
      )
        throw new ManagementError('BAD_REQUEST');
      const signal = AbortSignal.timeout(6000),
        row = await own(p, eventId, signal);
      if (row.publicationStatus === 'published') return row;
      if (!row.version || row.version !== input.expectedVersion)
        throw new ManagementError('VERSION_CONFLICT');
      if (Date.parse(row.startsAt) <= clock().getTime())
        throw new ManagementError('NOT_READY');
      const c = await readiness.get(row.eventId, authorization, signal);
      if (
        !c ||
        c.eventId !== row.eventId ||
        c.state !== 'open' ||
        c.totalCapacity < 1
      )
        throw new ManagementError('NOT_READY');
      return storedEvent(
        await store.edit(
          row,
          { publicationStatus: 'published', updatedAt: clock().toISOString() },
          signal,
        ),
      );
    },
  };
}
export type Management = ReturnType<typeof createManagement>;
