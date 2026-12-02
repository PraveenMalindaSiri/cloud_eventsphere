import { createEntry, type EntryStore } from './entry.js';
import {
  candidateSet,
  hasGroup,
  parseEvent,
  eventFingerprint,
  ticketSet,
  TicketingError,
  unavailable,
  reservationPattern,
  subjectValid,
  type TicketSet,
  type Principal,
} from './model.js';
export type Store = {
  read: (id: string, signal: AbortSignal) => Promise<unknown>;
  insert: (item: TicketSet, signal: AbortSignal) => Promise<void>;
};
export function createTicketing({
  store,
  clock = () => new Date(),
}: {
  store: Store;
  clock?: () => Date;
}) {
  return {
    entry: createEntry({ store: store as EntryStore, clock }),
    async issue(input: unknown, signal = AbortSignal.timeout(10000)) {
      const event = parseEvent(input),
        fingerprint = eventFingerprint(event);
      const existing = async () => {
        const value = await store.read(event.data.reservationId, signal);
        if (!value) return;
        const row = ticketSet(value);
        if (row.sourceFingerprint !== fingerprint)
          throw new TicketingError('SOURCE_CONFLICT');
        return row;
      };
      const before = await existing();
      if (before) return before;
      const candidate = candidateSet(event, clock());
      try {
        await store.insert(candidate, signal);
        return candidate;
      } catch {
        const won = await existing();
        if (won) return won;
        throw unavailable();
      }
    },
    async own(principal: Principal, id: string) {
      if (
        !principal ||
        !hasGroup(principal, 'attendee') ||
        !subjectValid(principal.subject)
      )
        throw new TicketingError('FORBIDDEN');
      if (!reservationPattern.test(id)) throw new TicketingError('BAD_REQUEST');
      const value = await store.read(id, AbortSignal.timeout(3000));
      if (!value) throw new TicketingError('NOT_FOUND');
      const row = ticketSet(value);
      if (row.source.data.attendeeSubject !== principal.subject)
        throw new TicketingError('NOT_FOUND');
      return row;
    },
  };
}
export type Ticketing = ReturnType<typeof createTicketing>;
