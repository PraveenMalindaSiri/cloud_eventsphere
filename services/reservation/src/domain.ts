import {
  attendee,
  eventId,
  fingerprint,
  reservationId,
  ReservationError,
  TransactionFailure,
  unavailable,
  utc,
  type Principal,
  type Store,
  type Catalogue,
  type Confirmation,
} from './model.js';

export function createReservationService({
  store,
  catalogue,
  clock = () => new Date(),
}: {
  store: Store;
  catalogue: Catalogue;
  clock?: () => Date;
}) {
  const publicEvent = async (id: string, signal: AbortSignal) => {
    const event = await catalogue.get(id, signal);
    if (!event) throw new ReservationError('NOT_FOUND');
    if (event.eventId !== id || !utc(event.startsAt)) throw unavailable();
    if (Date.parse(event.startsAt) <= clock().getTime())
      throw new ReservationError('NOT_FOUND');
    return event;
  };
  return {
    async availability(value: unknown) {
      const id = eventId(value),
        signal = AbortSignal.timeout(5500);
      await publicEvent(id, signal);
      const row = await store.capacity(id, signal);
      if (!row || row.state !== 'open') throw unavailable();
      return {
        eventId: id,
        totalCapacity: row.totalCapacity,
        remainingCapacity: row.remainingCapacity,
      };
    },
    async own(principal: Principal, id: string) {
      const subject = attendee(principal);
      if (!/^res_[a-f0-9]{64}$/.test(id))
        throw new ReservationError('BAD_REQUEST');
      const row = await store.reservation(id, AbortSignal.timeout(3000));
      if (!row || row.attendeeSubject !== subject)
        throw new ReservationError('NOT_FOUND');
      return row;
    },
    async confirm(
      principal: Principal,
      input: { eventId: string; quantity: number; idempotencyKey: string },
    ) {
      const subject = attendee(principal);
      if (
        !input ||
        !Number.isInteger(input.quantity) ||
        input.quantity < 1 ||
        input.quantity > 10 ||
        typeof input.idempotencyKey !== 'string' ||
        !/^[A-Za-z0-9][A-Za-z0-9_-]{7,127}$/.test(input.idempotencyKey)
      )
        throw new ReservationError('BAD_REQUEST');
      const id = eventId(input.eventId),
        signal = AbortSignal.timeout(7000);
      const key = reservationId(subject, input.idempotencyKey),
        hash = fingerprint(id, input.quantity);
      const existing = async () => {
        const row = await store.reservation(key, signal);
        if (
          row &&
          (row.attendeeSubject !== subject || row.fingerprint !== hash)
        )
          throw new ReservationError('IDEMPOTENCY_CONFLICT');
        return row;
      };
      const replay = await existing();
      if (replay) return replay;
      await publicEvent(id, signal);
      // Validate stored integer invariants; the transaction remains authoritative
      // for capacity and publication of the confirmation under concurrency.
      if (!(await store.capacity(id, signal))) throw unavailable();
      const record: Confirmation = {
        reservationId: key,
        attendeeSubject: subject,
        eventId: id,
        quantity: input.quantity,
        fingerprint: hash,
        status: 'confirmed',
        createdAt: clock().toISOString(),
        publicationState: 'PENDING',
      };
      record.pendingKey = `${record.createdAt}#${record.reservationId}`;
      for (let attempt = 0; attempt < 3 && !signal.aborted; attempt++) {
        try {
          await store.confirm(record, signal);
          return record;
        } catch (error) {
          // Reconcile every failure, including an ambiguous committed timeout.
          const won = await existing();
          if (won) return won;
          if (
            error instanceof TransactionFailure &&
            error.reasons[0] === 'ConditionalCheckFailed'
          ) {
            const row = await store.capacity(id, signal);
            if (!row) throw unavailable();
            if (row.state !== 'open' || row.remainingCapacity < input.quantity)
              throw new ReservationError('CAPACITY_EXHAUSTED');
          }
          if (attempt < 2 && !signal.aborted)
            await new Promise((resolve) =>
              setTimeout(resolve, 25 * 2 ** attempt),
            );
        }
      }
      // Caller must reuse the same key; never compensate an uncertain commit.
      throw unavailable();
    },
  };
}
export type ReservationService = ReturnType<typeof createReservationService>;
