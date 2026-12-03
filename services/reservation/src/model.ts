import { createHash } from 'node:crypto';

export const capacityTable = 'eventsphere-local-reservation-capacity';
export const reservationTable = 'eventsphere-local-reservations';
export const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export type FailureCode =
  | 'UNAUTHENTICATED'
  | 'BAD_REQUEST'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'IDEMPOTENCY_CONFLICT'
  | 'CONFIGURATION_CONFLICT'
  | 'CAPACITY_EXHAUSTED'
  | 'DEPENDENCY_UNAVAILABLE';
export class ReservationError extends Error {
  constructor(public code: FailureCode) {
    super(code);
  }
}
export const unavailable = () => new ReservationError('DEPENDENCY_UNAVAILABLE');
export const utc = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString() === value;
export const subjectValid = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,127}$/.test(value);
export type Principal = { subject: string; role?: string; groups?: string[] };
export const hasGroup = (p: Principal, group: string) =>
  p.groups ? p.groups.includes(group) : p.role === group;
export type Capacity = {
  eventId: string;
  totalCapacity: number;
  remainingCapacity: number;
  state: 'open' | 'closed';
  organiserId?: string;
  configurationVersion?: number;
  createdAt: string;
  updatedAt: string;
};
export type Confirmation = {
  reservationId: string;
  attendeeSubject: string;
  eventId: string;
  quantity: number;
  fingerprint: string;
  status: 'confirmed';
  createdAt: string;
  publicationState?: 'PENDING' | 'SENT' | 'BLOCKED';
  pendingKey?: string;
  publishedAt?: string;
  publicationError?: 'INVALID_CONFIRMATION';
};
export type CatalogueEvent = {
  eventId: string;
  title: string;
  description: string;
  venue: string;
  startsAt: string;
};
export interface Catalogue {
  get(id: string, signal: AbortSignal): Promise<CatalogueEvent | undefined>;
}
export interface Store {
  capacity(id: string, signal: AbortSignal): Promise<Capacity | undefined>;
  reservation(
    id: string,
    signal: AbortSignal,
  ): Promise<Confirmation | undefined>;
  confirm(record: Confirmation, signal: AbortSignal): Promise<void>;
}
export class TransactionFailure extends Error {
  constructor(public reasons: string[] = []) {
    super('Transaction outcome requires reconciliation');
  }
}
export function eventId(value: unknown) {
  if (typeof value !== 'string' || !uuid.test(value))
    throw new ReservationError('BAD_REQUEST');
  return value.toLowerCase();
}
export function attendee(principal: Principal) {
  if (
    !principal ||
    !hasGroup(principal, 'attendee') ||
    !subjectValid(principal.subject)
  )
    throw new ReservationError('FORBIDDEN');
  return principal.subject;
}
const digest = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const reservationId = (subject: string, key: string) =>
  `res_${digest([subject, key])}`;
export const fingerprint = (id: string, quantity: number) =>
  digest([id, quantity]);
export function capacityRow(value: unknown): Capacity {
  const row = value as Capacity;
  if (
    !row ||
    typeof row.eventId !== 'string' ||
    !uuid.test(row.eventId) ||
    !Number.isInteger(row.totalCapacity) ||
    row.totalCapacity < 0 ||
    row.totalCapacity > 1000000 ||
    !Number.isInteger(row.remainingCapacity) ||
    row.remainingCapacity < 0 ||
    row.remainingCapacity > row.totalCapacity ||
    !['open', 'closed'].includes(row.state) ||
    ((row.organiserId !== undefined ||
      row.configurationVersion !== undefined) &&
      (!subjectValid(row.organiserId) ||
        !Number.isSafeInteger(row.configurationVersion) ||
        row.configurationVersion! < 1)) ||
    !utc(row.createdAt) ||
    !utc(row.updatedAt)
  )
    throw unavailable();
  return row;
}
export function confirmationRow(value: unknown): Confirmation {
  const row = value as Confirmation;
  if (
    !row ||
    typeof row.eventId !== 'string' ||
    !/^res_[a-f0-9]{64}$/.test(row.reservationId) ||
    !subjectValid(row.attendeeSubject) ||
    !uuid.test(row.eventId) ||
    !Number.isInteger(row.quantity) ||
    row.quantity < 1 ||
    row.quantity > 10 ||
    !/^[a-f0-9]{64}$/.test(row.fingerprint) ||
    row.fingerprint !== fingerprint(row.eventId, row.quantity) ||
    row.status !== 'confirmed' ||
    !utc(row.createdAt) ||
    (row.publicationState === undefined
      ? row.pendingKey !== undefined ||
        row.publishedAt !== undefined ||
        row.publicationError !== undefined
      : row.publicationState === 'PENDING'
        ? row.pendingKey !== `${row.createdAt}#${row.reservationId}` ||
          row.publishedAt !== undefined ||
          row.publicationError !== undefined
        : row.publicationState === 'SENT'
          ? !utc(row.publishedAt) ||
            row.pendingKey !== undefined ||
            row.publicationError !== undefined
          : row.publicationState === 'BLOCKED'
            ? row.publicationError !== 'INVALID_CONFIRMATION' ||
              row.pendingKey !== undefined ||
              row.publishedAt !== undefined
            : true)
  )
    throw unavailable();
  return row;
}
