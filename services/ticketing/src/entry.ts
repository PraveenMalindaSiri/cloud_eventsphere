import { setTimeout as delay } from 'node:timers/promises';
import {
  digest,
  entryRecord,
  entryReceipt,
  hasGroup,
  reservationPattern,
  subjectValid,
  ticketPattern,
  ticketSet,
  TicketingError,
  unavailable,
  uuid,
  type EntryRecord,
  type Principal,
  type TicketSet,
} from './model.js';
import type { Store } from './domain.js';

export type EntryStore = Store & {
  readEntry(id: string, signal: AbortSignal): Promise<unknown>;
  accept(
    row: TicketSet,
    index: number,
    entry: EntryRecord,
    signal: AbortSignal,
  ): Promise<void>;
};
export function createEntry({
  store,
  clock = () => new Date(),
}: {
  store: EntryStore;
  clock?: () => Date;
}) {
  return async (
    principal: Principal,
    reservationId: string,
    ticketId: string,
    body: unknown,
    key: unknown,
  ) => {
    if (
      !principal ||
      !subjectValid(principal.subject) ||
      !hasGroup(principal, 'venue-staff')
    )
      throw new TicketingError('FORBIDDEN');
    const input = body as { eventId?: unknown };
    if (
      !reservationPattern.test(reservationId) ||
      !ticketPattern.test(ticketId) ||
      !uuid.test(ticketId.slice(4)) ||
      !input ||
      Array.isArray(input) ||
      Object.keys(input).join() !== 'eventId' ||
      typeof input.eventId !== 'string' ||
      !uuid.test(input.eventId) ||
      typeof key !== 'string' ||
      !/^[A-Za-z0-9][A-Za-z0-9_-]{7,127}$/.test(key)
    )
      throw new TicketingError('BAD_REQUEST');
    const operationDigest = digest([
      'entry-v1',
      principal.subject,
      reservationId,
      ticketId,
      key,
      input.eventId,
    ]);
    const signal = AbortSignal.timeout(8000);
    // Read ledger first, then state: a commit between the reads is reconciled again
    // before reporting contradiction. Never use an uncertain read as permission.
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const storedEntry = await store.readEntry(ticketId, signal);
        const ledger = storedEntry ? entryRecord(storedEntry) : undefined;
        if (ledger && ledger.reservationId !== reservationId)
          throw new TicketingError('NOT_FOUND');
        const value = await store.read(reservationId, signal);
        if (!value) {
          if (ledger) throw unavailable();
          throw new TicketingError('NOT_FOUND');
        }
        const row = ticketSet(value),
          index = row.tickets.findIndex((t) => t.ticketId === ticketId);
        if (index < 0) {
          if (ledger) throw unavailable();
          throw new TicketingError('NOT_FOUND');
        }
        const ticket = row.tickets[index]!;
        if (ledger) {
          const e = entryRecord(ledger);
          if (
            e.ticketId !== ticketId ||
            ticket.status !== 'used' ||
            ticket.usedAt !== e.acceptedAt ||
            e.ticketId !== ticketId ||
            e.reservationId !== reservationId ||
            e.eventId !== row.source.data.eventId
          )
            throw unavailable();
          if (
            e.eventId !== input.eventId ||
            e.operationDigest !== operationDigest ||
            e.staffSubject !== principal.subject
          )
            throw new TicketingError('ALREADY_USED');
          return entryReceipt(e, true);
        }
        if (row.source.data.eventId !== input.eventId)
          throw new TicketingError('NOT_FOUND');
        if (ticket.status === 'used') {
          if (attempt < 3) continue;
          throw unavailable();
        }
        const entry: EntryRecord = {
          ticketId,
          reservationId,
          eventId: input.eventId,
          acceptedAt: clock().toISOString(),
          staffSubject: principal.subject,
          operationDigest,
        };
        try {
          await store.accept(row, index, entry, signal);
          return entryReceipt(entry, false);
        } catch {
          // Conditional conflicts and lost responses both require strong reconciliation.
        }
      } catch (error) {
        if (
          error instanceof TicketingError &&
          error.code !== 'DEPENDENCY_UNAVAILABLE'
        )
          throw error;
      }
      if (signal.aborted) break;
      await delay(20 * (attempt + 1));
    }
    // A final read may resolve a committed last attempt; it never initiates writes.
    try {
      const e = entryRecord(
        await store.readEntry(ticketId, AbortSignal.timeout(1000)),
      );
      const row = ticketSet(
        await store.read(reservationId, AbortSignal.timeout(1000)),
      );
      const t = row.tickets.find((t) => t.ticketId === ticketId);
      if (
        e.reservationId !== reservationId ||
        row.source.data.eventId !== e.eventId ||
        t?.status !== 'used' ||
        t.usedAt !== e.acceptedAt
      )
        throw unavailable();
      if (
        e.operationDigest !== operationDigest ||
        e.staffSubject !== principal.subject
      )
        throw new TicketingError('ALREADY_USED');
      return entryReceipt(e, true);
    } catch (e) {
      if (e instanceof TicketingError && e.code === 'ALREADY_USED') throw e;
      throw unavailable();
    }
  };
}
