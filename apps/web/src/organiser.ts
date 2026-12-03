import { config } from './config.ts';
export type OwnedEvent = {
  eventId: string;
  title: string;
  description: string;
  venue: string;
  startsAt: string;
  publicationStatus: 'draft' | 'published';
  version: number;
  createdAt: string;
  updatedAt: string;
};
export type OwnedCapacity = {
  eventId: string;
  totalCapacity: number;
  remainingCapacity: number;
  state: 'open' | 'closed';
  configurationVersion: number;
  createdAt: string;
  updatedAt: string;
};
export class ManagementFailure extends Error {
  constructor(
    public kind:
      | 'signin'
      | 'forbidden'
      | 'missing'
      | 'conflict'
      | 'invalid'
      | 'unavailable',
    public uncertain = false,
  ) {
    super(kind);
  }
}
const utc = (v: unknown): v is string =>
  typeof v === 'string' &&
  Number.isFinite(Date.parse(v)) &&
  new Date(v).toISOString() === v;
export function parseOwnedEvent(v: unknown): OwnedEvent {
  const r = v as OwnedEvent;
  if (
    !r ||
    Object.keys(r).sort().join() !==
      'createdAt,description,eventId,publicationStatus,startsAt,title,updatedAt,venue,version' ||
    !/^[a-f0-9-]{36}$/.test(r.eventId) ||
    ![r.title, r.description, r.venue].every(
      (x) => typeof x === 'string' && x.trim(),
    ) ||
    r.title.length > 120 ||
    r.description.length > 2000 ||
    r.venue.length > 120 ||
    !utc(r.startsAt) ||
    !utc(r.createdAt) ||
    !utc(r.updatedAt) ||
    !['draft', 'published'].includes(r.publicationStatus) ||
    !Number.isSafeInteger(r.version) ||
    r.version < 0
  )
    throw new ManagementFailure('unavailable', true);
  return r;
}
export function parseOwnedCapacity(v: unknown): OwnedCapacity {
  const r = v as OwnedCapacity;
  if (
    !r ||
    Object.keys(r).sort().join() !==
      'configurationVersion,createdAt,eventId,remainingCapacity,state,totalCapacity,updatedAt' ||
    !/^[a-f0-9-]{36}$/.test(r.eventId) ||
    !Number.isSafeInteger(r.totalCapacity) ||
    r.totalCapacity < 0 ||
    r.totalCapacity > 1000000 ||
    !Number.isSafeInteger(r.remainingCapacity) ||
    r.remainingCapacity < 0 ||
    r.remainingCapacity > r.totalCapacity ||
    !Number.isSafeInteger(r.configurationVersion) ||
    r.configurationVersion < 1 ||
    !['open', 'closed'].includes(r.state) ||
    !utc(r.createdAt) ||
    !utc(r.updatedAt)
  )
    throw new ManagementFailure('unavailable', true);
  return r;
}
export async function managementRequest(
  service: 'catalogue' | 'reservation',
  suffix: string,
  access: string,
  signal: AbortSignal,
  body?: unknown,
  method: 'GET' | 'POST' | 'PUT' = 'GET',
) {
  if (!access) throw new ManagementFailure('signin');
  if (
    !/^(?:\/[a-f0-9-]{36}(?:\/publish|\/capacity)?|\?cursor=[A-Za-z0-9_-]{1,1024})$/.test(
      suffix,
    ) &&
    suffix !== ''
  )
    throw new ManagementFailure('invalid');
  try {
    const r = await fetch(
      `${config.apiBaseUrl}/api/v1/${service}/organiser/events${suffix}`,
      {
        method,
        headers: {
          Authorization: 'Bearer ' + access,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
        cache: 'no-store',
        redirect: 'error',
      },
    );
    if (!r.ok)
      throw new ManagementFailure(
        r.status === 401
          ? 'signin'
          : r.status === 403
            ? 'forbidden'
            : r.status === 404
              ? 'missing'
              : r.status === 409
                ? 'conflict'
                : r.status >= 500
                  ? 'unavailable'
                  : 'invalid',
        r.status >= 500 && method !== 'GET',
      );
    const raw = await r.text();
    if (raw.length > 65536) throw Error();
    const value = JSON.parse(raw);
    if (service === 'reservation') {
      const c = parseOwnedCapacity(value.capacity);
      if ('/' + c.eventId + '/capacity' !== suffix) throw Error();
      return { capacity: c };
    }
    if (method === 'GET' && (suffix === '' || suffix.startsWith('?cursor='))) {
      if (
        !Array.isArray(value.items) ||
        value.items.length > 20 ||
        (value.nextCursor !== null &&
          (typeof value.nextCursor !== 'string' ||
            value.nextCursor.length > 1024 ||
            !/^[\w-]+$/.test(value.nextCursor)))
      )
        throw Error();
      return {
        items: value.items.map(parseOwnedEvent) as OwnedEvent[],
        nextCursor: value.nextCursor as string | null,
      };
    }
    const event = parseOwnedEvent(value.event);
    if (suffix !== '' && !suffix.startsWith('/' + event.eventId)) throw Error();
    return { event };
  } catch (e) {
    if (e instanceof ManagementFailure) throw e;
    throw new ManagementFailure('unavailable', method !== 'GET');
  }
}
export const managementMessage = (e: ManagementFailure) =>
  e.kind === 'signin'
    ? 'Sign in again, then refresh your events.'
    : e.kind === 'forbidden'
      ? 'Organiser access is required.'
      : e.kind === 'missing'
        ? 'This owned record is not available.'
        : e.kind === 'conflict'
          ? 'Refresh before editing again. The version changed, the event is published, or capacity would fall below booked places.'
          : e.uncertain
            ? 'The change may have been saved. Refresh and reconcile the current event/capacity before making another change.'
            : e.kind === 'invalid'
              ? 'Check the fields and future UTC start time.'
              : 'Management is temporarily unavailable. Refresh later.';

export function ownedListSuffix(cursor?: string | null) {
  if (!cursor) return '';
  if (cursor.length > 1024 || !/^[A-Za-z0-9_-]+$/.test(cursor))
    throw new ManagementFailure('invalid');
  return '?cursor=' + encodeURIComponent(cursor);
}
