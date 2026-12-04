import { config } from './config.ts';
export type Tickets = {
  reservationId: string;
  eventId: string;
  quantity: number;
  status: 'issued';
  issuedAt: string;
  tickets: {
    ticketId: string;
    sequence: number;
    status: 'issued' | 'used';
    usedAt?: string;
  }[];
};
export function ticketUseSummary(tickets?: Tickets) {
  return tickets
    ? `${tickets.tickets.filter((t) => t.status === 'used').length} of ${tickets.quantity} tickets used`
    : 'Tickets not checked';
}
export class TicketFailure extends Error {
  constructor(
    public kind: 'pending' | 'signin' | 'forbidden' | 'unavailable' | 'invalid',
  ) {
    super(kind);
  }
}
export async function fetchTickets(
  id: string,
  access: string,
  signal: AbortSignal,
): Promise<Tickets> {
  if (!/^res_[a-f0-9]{64}$/.test(id)) throw new TicketFailure('invalid');
  if (!access) throw new TicketFailure('signin');
  try {
    const response = await fetch(
      `${config.apiBaseUrl}/api/v1/ticketing/reservations/${id}/tickets`,
      {
        headers: { Authorization: 'Bearer ' + access },
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.any([signal, AbortSignal.timeout(7000)]),
      },
    );
    if (!response.ok)
      throw new TicketFailure(
        response.status === 404
          ? 'pending'
          : response.status === 401
            ? 'signin'
            : response.status === 403
              ? 'forbidden'
              : response.status >= 500
                ? 'unavailable'
                : 'invalid',
      );
    const raw = await response.text();
    if (raw.length > 16384) throw new TicketFailure('invalid');
    const row = JSON.parse(raw)?.ticketSet;
    if (
      !row ||
      Object.keys(row).sort().join() !==
        'eventId,issuedAt,quantity,reservationId,status,tickets' ||
      row.reservationId !== id ||
      !/^[a-f0-9-]{36}$/.test(row.eventId) ||
      row.status !== 'issued' ||
      !Number.isInteger(row.quantity) ||
      row.quantity < 1 ||
      row.quantity > 10 ||
      typeof row.issuedAt !== 'string' ||
      !Number.isFinite(Date.parse(row.issuedAt)) ||
      new Date(row.issuedAt).toISOString() !== row.issuedAt ||
      !Array.isArray(row.tickets) ||
      row.tickets.length !== row.quantity ||
      row.tickets.some(
        (
          t: {
            ticketId: string;
            sequence: number;
            status: string;
            usedAt?: string;
          },
          i: number,
        ) =>
          !t ||
          !(
            (Object.keys(t).sort().join() === 'sequence,status,ticketId' &&
              t.status === 'issued') ||
            (Object.keys(t).sort().join() ===
              'sequence,status,ticketId,usedAt' &&
              t.status === 'used' &&
              typeof t.usedAt === 'string' &&
              Number.isFinite(Date.parse(t.usedAt)) &&
              new Date(t.usedAt).toISOString() === t.usedAt)
          ) ||
          !/^tkt_[a-f0-9-]{36}$/.test(t.ticketId) ||
          t.sequence !== i + 1,
      ) ||
      new Set(row.tickets.map((t: { ticketId: string }) => t.ticketId)).size !==
        row.quantity
    )
      throw new TicketFailure('invalid');
    return row;
  } catch (e) {
    if (e instanceof TicketFailure) throw e;
    throw new TicketFailure('unavailable');
  }
}
