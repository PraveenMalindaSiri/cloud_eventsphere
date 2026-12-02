import { createHash } from 'node:crypto';
import { confirmationRow } from './model.js';

export const publicationIndex = 'pending-publication';
export function confirmedEvent(value: unknown) {
  const row = confirmationRow(value);
  return {
    eventId:
      'ev_' +
      createHash('sha256')
        .update(JSON.stringify(['ReservationConfirmed', 1, row.reservationId]))
        .digest('hex'),
    eventType: 'ReservationConfirmed' as const,
    schemaVersion: 1 as const,
    occurredAt: row.createdAt,
    correlationId: row.reservationId,
    data: {
      reservationId: row.reservationId,
      eventId: row.eventId,
      attendeeSubject: row.attendeeSubject,
      quantity: row.quantity,
    },
  };
}
