import { config } from './config.ts';
import { EventFailure } from './events.ts';
export type Availability = {
  eventId: string;
  totalCapacity: number;
  remainingCapacity: number;
};
export async function fetchAvailability(
  id: string,
  signal: AbortSignal,
): Promise<Availability> {
  try {
    signal.throwIfAborted();
    const response = await fetch(
      `${config.apiBaseUrl}/api/v1/reservation/events/${encodeURIComponent(id)}/availability`,
      {
        signal: AbortSignal.any([signal, AbortSignal.timeout(6500)]),
        cache: 'no-store',
      },
    );
    if (response.status === 404) throw new EventFailure('missing');
    if (!response.ok)
      throw new EventFailure(
        response.status >= 500 ? 'unavailable' : 'invalid',
      );
    const row = (await response.json()) as Availability;
    if (
      !row ||
      Object.keys(row).sort().join() !==
        'eventId,remainingCapacity,totalCapacity' ||
      row.eventId !== id ||
      !Number.isInteger(row.totalCapacity) ||
      row.totalCapacity < 0 ||
      row.totalCapacity > 1000000 ||
      !Number.isInteger(row.remainingCapacity) ||
      row.remainingCapacity < 0 ||
      row.remainingCapacity > row.totalCapacity
    )
      throw new EventFailure('invalid');
    return row;
  } catch (error) {
    if (signal.aborted) throw new EventFailure('cancelled');
    if (error instanceof EventFailure) throw error;
    throw new EventFailure(
      error instanceof SyntaxError ? 'invalid' : 'unavailable',
    );
  }
}
