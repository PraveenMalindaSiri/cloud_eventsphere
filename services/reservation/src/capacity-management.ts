import {
  capacityRow,
  eventId,
  hasGroup,
  subjectValid,
  ReservationError,
  unavailable,
  type Capacity,
  type Principal,
  type Store,
} from './model.js';
export interface CapacityStore extends Store {
  initialise(row: Capacity, signal: AbortSignal): Promise<void>;
  configure(
    old: Capacity,
    total: number,
    state: 'open' | 'closed',
    now: string,
    signal: AbortSignal,
  ): Promise<unknown>;
}
export interface OwnerProof {
  get(
    id: string,
    authorization: string,
    signal: AbortSignal,
  ): Promise<{ eventId: string } | undefined>;
}
export const capacityDto = (r: Capacity) => ({
  eventId: r.eventId,
  totalCapacity: r.totalCapacity,
  remainingCapacity: r.remainingCapacity,
  state: r.state,
  configurationVersion: r.configurationVersion!,
  createdAt: r.createdAt,
  updatedAt: r.updatedAt,
});
export function createCapacityManagement({
  store,
  catalogue,
  clock = () => new Date(),
}: {
  store: CapacityStore;
  catalogue: OwnerProof;
  clock?: () => Date;
}) {
  const organiser = (p: Principal) => {
    if (!p || !subjectValid(p.subject) || !hasGroup(p, 'organiser'))
      throw new ReservationError('FORBIDDEN');
    return p.subject;
  };
  const checked = (row: Capacity | undefined, owner: string) => {
    if (!row || !row.organiserId || row.organiserId !== owner)
      throw new ReservationError('NOT_FOUND');
    return row;
  };
  return {
    async get(p: Principal, value: string) {
      const owner = organiser(p),
        id = eventId(value);
      return checked(
        await store.capacity(id, AbortSignal.timeout(3000)),
        owner,
      );
    },
    async put(
      p: Principal,
      value: string,
      input: unknown,
      authorization: string,
    ) {
      const owner = organiser(p),
        id = eventId(value),
        b = input as {
          totalCapacity: number;
          state: 'open' | 'closed';
          expectedVersion: number;
        };
      if (
        !b ||
        Array.isArray(b) ||
        Object.keys(b).sort().join() !==
          'expectedVersion,state,totalCapacity' ||
        !Number.isSafeInteger(b.totalCapacity) ||
        b.totalCapacity < 0 ||
        b.totalCapacity > 1000000 ||
        !['open', 'closed'].includes(b.state) ||
        !Number.isSafeInteger(b.expectedVersion) ||
        b.expectedVersion < 0 ||
        b.expectedVersion >= Number.MAX_SAFE_INTEGER
      )
        throw new ReservationError('BAD_REQUEST');
      const signal = AbortSignal.timeout(6000),
        old = await store.capacity(id, signal),
        now = clock().toISOString();
      if (!old) {
        if (b.expectedVersion !== 0)
          throw new ReservationError('CONFIGURATION_CONFLICT');
        const proof = await catalogue.get(id, authorization, signal);
        if (!proof) throw new ReservationError('NOT_FOUND');
        if (proof.eventId !== id) throw unavailable();
        const row: Capacity = {
          eventId: id,
          totalCapacity: b.totalCapacity,
          remainingCapacity: b.totalCapacity,
          state: b.state,
          organiserId: owner,
          configurationVersion: 1,
          createdAt: now,
          updatedAt: now,
        };
        await store.initialise(row, signal);
        return row;
      }
      checked(old, owner);
      if (
        !old.configurationVersion ||
        old.configurationVersion !== b.expectedVersion
      )
        throw new ReservationError('CONFIGURATION_CONFLICT');
      const row = capacityRow(
        await store.configure(old, b.totalCapacity, b.state, now, signal),
      );
      if (row.organiserId !== owner || row.eventId !== id) throw unavailable();
      return row;
    },
  };
}
export type CapacityManagement = ReturnType<typeof createCapacityManagement>;
