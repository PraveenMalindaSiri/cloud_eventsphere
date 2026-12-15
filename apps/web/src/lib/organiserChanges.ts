import type { OwnedEvent, OwnedCapacity } from './organiser';
export type DraftFields = {
  title: string;
  description: string;
  venue: string;
  startsAt: string;
};
export function organiserChanges(
  event: OwnedEvent | undefined,
  capacity: OwnedCapacity | undefined,
  fields: DraftFields,
  total: number,
  state: 'open' | 'closed',
) {
  const metadata =
    event?.publicationStatus !== 'published' &&
    (Object.keys(fields) as (keyof DraftFields)[]).some(
      (k) => fields[k] !== (event?.[k] ?? ''),
    );
  const places =
    !!event &&
    (total !== (capacity?.totalCapacity ?? 0) ||
      state !== (capacity?.state ?? 'open'));
  return metadata || places;
}
export function mergeOwned(previous: OwnedEvent[], next: OwnedEvent[]) {
  return [
    ...new Map([...previous, ...next].map((e) => [e.eventId, e])).values(),
  ];
}
