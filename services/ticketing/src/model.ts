import { createHash, randomUUID } from 'node:crypto';
export class TicketingError extends Error {
  constructor(
    public code:
      | 'BAD_REQUEST'
      | 'UNAUTHENTICATED'
      | 'FORBIDDEN'
      | 'NOT_FOUND'
      | 'DEPENDENCY_UNAVAILABLE'
      | 'INVALID_EVENT'
      | 'SOURCE_CONFLICT'
      | 'ALREADY_USED',
  ) {
    super(code);
  }
}
export const unavailable = () => new TicketingError('DEPENDENCY_UNAVAILABLE');
export const subjectValid = (v: unknown): v is string =>
  typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,127}$/.test(v);
export type Principal = { subject: string; role?: string; groups?: string[] };
export const hasGroup = (p: Principal, group: string) =>
  p.groups ? p.groups.includes(group) : p.role === group;
export const utc = (v: unknown): v is string =>
  typeof v === 'string' &&
  Number.isFinite(Date.parse(v)) &&
  new Date(v).toISOString() === v;
export const reservationPattern = /^res_[a-f0-9]{64}$/;
export const uuid =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export const digest = (v: unknown) =>
  createHash('sha256').update(JSON.stringify(v)).digest('hex');
export type ConfirmedEvent = {
  eventId: string;
  eventType: 'ReservationConfirmed';
  schemaVersion: 1;
  occurredAt: string;
  correlationId: string;
  data: {
    reservationId: string;
    eventId: string;
    attendeeSubject: string;
    quantity: number;
  };
};
export function parseEvent(input: unknown): ConfirmedEvent {
  const fail = () => {
    throw new TicketingError('INVALID_EVENT');
  };
  let value: unknown = input;
  if (typeof input === 'string') {
    if (Buffer.byteLength(input, 'utf8') > 8192) fail();
    try {
      value = JSON.parse(input);
    } catch {
      fail();
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return fail();
  const row = value as ConfirmedEvent,
    d = row.data;
  if (
    Object.keys(row).sort().join() !==
      'correlationId,data,eventId,eventType,occurredAt,schemaVersion' ||
    row.eventType !== 'ReservationConfirmed' ||
    row.schemaVersion !== 1 ||
    !utc(row.occurredAt) ||
    !d ||
    typeof d !== 'object' ||
    Array.isArray(d) ||
    Object.keys(d).sort().join() !==
      'attendeeSubject,eventId,quantity,reservationId' ||
    !reservationPattern.test(d.reservationId) ||
    !uuid.test(d.eventId) ||
    !subjectValid(d.attendeeSubject) ||
    !Number.isInteger(d.quantity) ||
    d.quantity < 1 ||
    d.quantity > 10 ||
    row.correlationId !== d.reservationId ||
    row.eventId !== 'ev_' + digest(['ReservationConfirmed', 1, d.reservationId])
  )
    return fail();
  const canonical: ConfirmedEvent = {
    eventId: row.eventId,
    eventType: 'ReservationConfirmed',
    schemaVersion: 1,
    occurredAt: row.occurredAt,
    correlationId: row.correlationId,
    data: {
      reservationId: d.reservationId,
      eventId: d.eventId,
      attendeeSubject: d.attendeeSubject,
      quantity: d.quantity,
    },
  };
  if (Buffer.byteLength(JSON.stringify(canonical), 'utf8') > 8192)
    return fail();
  return canonical;
}
export const eventFingerprint = (event: ConfirmedEvent) =>
  digest(parseEvent(event));
export type TicketSet = {
  reservationId: string;
  source: ConfirmedEvent;
  sourceFingerprint: string;
  issuedAt: string;
  status: 'issued';
  tickets: {
    ticketId: string;
    sequence: number;
    status?: 'issued' | 'used';
    usedAt?: string;
  }[];
};
export function ticketSet(value: unknown): TicketSet {
  const r = value as TicketSet;
  try {
    const e = parseEvent(r?.source);
    if (
      r.reservationId !== e.data.reservationId ||
      r.sourceFingerprint !== eventFingerprint(e) ||
      !utc(r.issuedAt) ||
      r.status !== 'issued' ||
      !Array.isArray(r.tickets) ||
      r.tickets.length !== e.data.quantity ||
      r.tickets.some(
        (t, i) =>
          !t ||
          !validTicketState(t) ||
          !/^tkt_[a-f0-9-]{36}$/.test(t.ticketId) ||
          !uuid.test(t.ticketId.slice(4)) ||
          t.sequence !== i + 1,
      ) ||
      new Set(r.tickets.map((t) => t.ticketId)).size !== r.tickets.length
    )
      throw Error();
    return r;
  } catch {
    throw unavailable();
  }
}
export const candidateSet = (e: ConfirmedEvent, now: Date): TicketSet => ({
  reservationId: e.data.reservationId,
  source: e,
  sourceFingerprint: eventFingerprint(e),
  issuedAt: now.toISOString(),
  status: 'issued',
  tickets: Array.from({ length: e.data.quantity }, (_, i) => ({
    ticketId: 'tkt_' + randomUUID(),
    sequence: i + 1,
    status: 'issued',
  })),
});
export const publicTickets = (r: TicketSet) => ({
  reservationId: r.reservationId,
  eventId: r.source.data.eventId,
  quantity: r.source.data.quantity,
  status: r.status,
  issuedAt: r.issuedAt,
  tickets: r.tickets.map((t) => ({
    ticketId: t.ticketId,
    sequence: t.sequence,
    status: t.status ?? 'issued',
    ...(t.usedAt ? { usedAt: t.usedAt } : {}),
  })),
});

export const ticketPattern = /^tkt_[a-f0-9-]{36}$/;
export function validTicketState(t: { status?: unknown; usedAt?: unknown }) {
  const keys = Object.keys(t).sort().join();
  return (
    (keys === 'sequence,ticketId' &&
      t.status === undefined &&
      t.usedAt === undefined) ||
    (keys === 'sequence,status,ticketId' && t.status === 'issued') ||
    (keys === 'sequence,status,ticketId,usedAt' &&
      t.status === 'used' &&
      utc(t.usedAt))
  );
}
export type EntryRecord = {
  ticketId: string;
  reservationId: string;
  eventId: string;
  acceptedAt: string;
  staffSubject: string;
  operationDigest: string;
};
export const entryReceipt = (e: EntryRecord, replayed: boolean) => ({
  ticketId: e.ticketId,
  reservationId: e.reservationId,
  eventId: e.eventId,
  acceptedAt: e.acceptedAt,
  replayed,
});
export function entryRecord(value: unknown): EntryRecord {
  const e = value as EntryRecord;
  if (
    !e ||
    Object.keys(e).sort().join() !==
      'acceptedAt,eventId,operationDigest,reservationId,staffSubject,ticketId' ||
    !ticketPattern.test(e.ticketId) ||
    !uuid.test(e.ticketId.slice(4)) ||
    !reservationPattern.test(e.reservationId) ||
    !uuid.test(e.eventId) ||
    !utc(e.acceptedAt) ||
    !subjectValid(e.staffSubject) ||
    !/^[a-f0-9]{64}$/.test(e.operationDigest)
  )
    throw unavailable();
  return e;
}
