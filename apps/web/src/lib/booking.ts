import { config } from './config.ts';
export type Attempt = { eventId: string; quantity: number; key: string };
export type Receipt = {
  reservationId: string;
  eventId: string;
  quantity: number;
  status: 'confirmed';
  createdAt: string;
};
export class BookingFailure extends Error {
  constructor(
    public kind:
      | 'signin'
      | 'forbidden'
      | 'conflict'
      | 'invalid'
      | 'unavailable'
      | 'missing',
    public uncertain = false,
  ) {
    super(kind);
  }
}
export function newAttempt(
  eventId: string,
  quantity: number,
  key = crypto.randomUUID(),
): Attempt {
  if (
    !/^[a-f0-9-]{36}$/.test(eventId) ||
    !Number.isInteger(quantity) ||
    quantity < 1 ||
    quantity > 10 ||
    !/^[A-Za-z0-9][A-Za-z0-9_-]{7,127}$/.test(key)
  )
    throw new BookingFailure('invalid');
  return { eventId, quantity, key };
}
export function pendingAttempt(
  storage: Storage,
  subject: string,
  eventId: string,
): Attempt | undefined {
  const raw = storage.getItem(`eventsphere.pending.${subject}.${eventId}`);
  if (!raw) return;
  try {
    const value = JSON.parse(raw);
    if (value.eventId !== eventId) throw new Error();
    return newAttempt(value.eventId, value.quantity, value.key);
  } catch {
    throw new BookingFailure('invalid', true);
  }
}
export function rememberAttempt(
  storage: Storage,
  subject: string,
  attempt: Attempt,
) {
  storage.setItem(
    `eventsphere.pending.${subject}.${attempt.eventId}`,
    JSON.stringify(attempt),
  );
}
export function forgetAttempt(
  storage: Storage,
  subject: string,
  eventId: string,
) {
  storage.removeItem(`eventsphere.pending.${subject}.${eventId}`);
}
export function parseReceipt(value: unknown): Receipt {
  const row = (value as { reservation?: Receipt } | null)?.reservation;
  if (
    !row ||
    Object.keys(row).sort().join() !==
      'createdAt,eventId,quantity,reservationId,status' ||
    !/^res_[a-f0-9]{64}$/.test(row.reservationId) ||
    !/^[a-f0-9-]{36}$/.test(row.eventId) ||
    !Number.isInteger(row.quantity) ||
    row.quantity < 1 ||
    row.quantity > 10 ||
    row.status !== 'confirmed' ||
    typeof row.createdAt !== 'string' ||
    !Number.isFinite(Date.parse(row.createdAt)) ||
    new Date(row.createdAt).toISOString() !== row.createdAt
  )
    throw new BookingFailure('invalid', true);
  return row;
}
async function request(
  path: string,
  access: string,
  signal: AbortSignal,
  attempt?: Attempt,
) {
  if (!access) throw new BookingFailure('signin');
  try {
    const response = await fetch(
      `${config.apiBaseUrl}/api/v1/reservation/reservations${path}`,
      {
        method: attempt ? 'POST' : 'GET',
        headers: {
          Authorization: `Bearer ${access}`,
          ...(attempt
            ? {
                'Content-Type': 'application/json',
                'Idempotency-Key': attempt.key,
              }
            : {}),
        },
        ...(attempt
          ? {
              body: JSON.stringify({
                eventId: attempt.eventId,
                quantity: attempt.quantity,
              }),
            }
          : {}),
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
      },
    );
    if (!response.ok)
      throw new BookingFailure(
        response.status === 401
          ? 'signin'
          : response.status === 403
            ? 'forbidden'
            : response.status === 409
              ? 'conflict'
              : response.status === 404
                ? 'missing'
                : response.status >= 500
                  ? 'unavailable'
                  : 'invalid',
        response.status >= 500,
      );
    const receipt = parseReceipt(await response.json());
    if (
      attempt &&
      (receipt.eventId !== attempt.eventId ||
        receipt.quantity !== attempt.quantity)
    )
      throw new BookingFailure('invalid', true);
    return receipt;
  } catch (error) {
    if (error instanceof BookingFailure) throw error;
    throw new BookingFailure('unavailable', true);
  }
}
export const confirmAttempt = (
  attempt: Attempt,
  access: string,
  signal: AbortSignal,
) => request('', access, signal, attempt);
export function retrieveReservation(
  id: string,
  access: string,
  signal: AbortSignal,
) {
  if (!/^res_[a-f0-9]{64}$/.test(id))
    return Promise.reject(new BookingFailure('invalid'));
  return request('/' + id, access, signal);
}
