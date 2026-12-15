export type TicketIdentity = {
  eventId: string;
  reservationId: string;
  ticketId: string;
};
const uuid =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export function ticketIdentity(value: unknown): value is TicketIdentity {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const r = value as TicketIdentity;
  return (
    typeof r.eventId === 'string' &&
    uuid.test(r.eventId) &&
    typeof r.reservationId === 'string' &&
    /^res_[a-f0-9]{64}$/.test(r.reservationId) &&
    typeof r.ticketId === 'string' &&
    r.ticketId.startsWith('tkt_') &&
    uuid.test(r.ticketId.slice(4))
  );
}
export function encodeTicketQr(value: TicketIdentity) {
  if (!ticketIdentity(value)) throw new Error('Invalid ticket identifiers');
  return JSON.stringify({
    type: 'eventsphere.ticket',
    v: 1,
    eventId: value.eventId,
    reservationId: value.reservationId,
    ticketId: value.ticketId,
  });
}
export function decodeTicketQr(text: string): TicketIdentity | undefined {
  if (typeof text !== 'string' || text.length > 512) return;
  try {
    const r = JSON.parse(text);
    if (
      !r ||
      typeof r !== 'object' ||
      Object.keys(r).sort().join() !==
        'eventId,reservationId,ticketId,type,v' ||
      r.type !== 'eventsphere.ticket' ||
      r.v !== 1 ||
      !ticketIdentity(r)
    )
      return;
    return {
      eventId: r.eventId,
      reservationId: r.reservationId,
      ticketId: r.ticketId,
    };
  } catch {
    return;
  }
}
