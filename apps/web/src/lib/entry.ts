import { config } from './config.ts';
export type EntryAttempt = {
  eventId: string;
  reservationId: string;
  ticketId: string;
  key: string;
};
export type EntryReceipt = Omit<EntryAttempt, 'key'> & {
  acceptedAt: string;
  replayed: boolean;
};
export class EntryFailure extends Error {
  constructor(
    public kind: 'signin' | 'forbidden' | 'used' | 'invalid' | 'unavailable',
    public uncertain = false,
  ) {
    super(kind);
  }
}
export function entryAttempt(
  eventId: string,
  reservationId: string,
  ticketId: string,
  key = crypto.randomUUID(),
): EntryAttempt {
  if (
    !/^[a-f0-9-]{36}$/.test(eventId) ||
    !/^res_[a-f0-9]{64}$/.test(reservationId) ||
    !/^tkt_[a-f0-9-]{36}$/.test(ticketId) ||
    !/^[A-Za-z0-9][A-Za-z0-9_-]{7,127}$/.test(key)
  )
    throw new EntryFailure('invalid');
  return { eventId, reservationId, ticketId, key };
}
const storageKey = (identity: string) =>
  `eventsphere.pending-entry.${identity}`;
export function restoreEntry(
  storage: Storage,
  identity: string,
): EntryAttempt | undefined {
  const raw = storage.getItem(storageKey(identity));
  if (!raw) return;
  try {
    const a = JSON.parse(raw);
    return entryAttempt(a.eventId, a.reservationId, a.ticketId, a.key);
  } catch {
    throw new EntryFailure('invalid', true);
  }
}
export function rememberEntry(
  storage: Storage,
  identity: string,
  attempt: EntryAttempt,
) {
  storage.setItem(storageKey(identity), JSON.stringify(attempt));
}
export function forgetEntry(storage: Storage, identity: string) {
  storage.removeItem(storageKey(identity));
}
export async function validateEntry(
  a: EntryAttempt,
  access: string,
  signal: AbortSignal,
): Promise<EntryReceipt> {
  if (!access) throw new EntryFailure('signin', true);
  try {
    const r = await fetch(
      `${config.apiBaseUrl}/api/v1/ticketing/reservations/${a.reservationId}/tickets/${a.ticketId}/entry`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${access}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': a.key,
        },
        body: JSON.stringify({ eventId: a.eventId }),
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
      },
    );
    if (!r.ok)
      throw new EntryFailure(
        r.status === 401
          ? 'signin'
          : r.status === 403
            ? 'forbidden'
            : r.status === 409
              ? 'used'
              : r.status >= 500
                ? 'unavailable'
                : 'invalid',
        r.status === 401 || r.status >= 500,
      );
    const raw = await r.text();
    if (raw.length > 4096) throw new EntryFailure('unavailable', true);
    const e = JSON.parse(raw)?.entry;
    if (
      !e ||
      Object.keys(e).sort().join() !==
        'acceptedAt,eventId,replayed,reservationId,ticketId' ||
      e.eventId !== a.eventId ||
      e.reservationId !== a.reservationId ||
      e.ticketId !== a.ticketId ||
      typeof e.replayed !== 'boolean' ||
      typeof e.acceptedAt !== 'string' ||
      !Number.isFinite(Date.parse(e.acceptedAt)) ||
      new Date(e.acceptedAt).toISOString() !== e.acceptedAt
    )
      throw new EntryFailure('unavailable', true);
    return e;
  } catch (e) {
    if (e instanceof EntryFailure) throw e;
    throw new EntryFailure('unavailable', true);
  }
}
export const entryMessage = (e: EntryFailure) =>
  e.kind === 'signin'
    ? 'Sign in again, then retry this same entry operation.'
    : e.kind === 'forbidden'
      ? 'Venue staff access is required.'
      : e.kind === 'used'
        ? 'Already used. Do not admit this ticket again.'
        : e.uncertain
          ? 'Temporarily unavailable. Keep this operation and retry; entry may already be recorded.'
          : 'Invalid or missing ticket references. Check the identifiers.';
