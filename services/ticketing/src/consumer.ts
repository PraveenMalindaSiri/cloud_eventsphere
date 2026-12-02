import { parseEvent } from './model.js';
import type { Ticketing } from './domain.js';
type Message = {
  messageId?: string;
  eventSource?: string;
  eventSourceARN?: string;
  body?: unknown;
};
export function createConsumer(
  service: Ticketing,
  sourceArn: string,
  log: (entry: {
    messageId: string;
    eventId?: string;
    reservationId?: string;
    outcome: string;
  }) => void = () => {},
) {
  return async (records: Message[]) => {
    if (
      !Array.isArray(records) ||
      records.length > 5 ||
      records.some(
        (r) =>
          !r ||
          typeof r.messageId !== 'string' ||
          !/^[A-Za-z0-9_-]{1,128}$/.test(r.messageId),
      )
    )
      throw Error('Invalid SQS batch');
    const failed: { itemIdentifier: string }[] = [],
      signal = AbortSignal.timeout(10000);
    for (const record of records) {
      let safe: { eventId: string; reservationId: string } | undefined;
      try {
        if (
          signal.aborted ||
          record.eventSource !== 'aws:sqs' ||
          record.eventSourceARN !== sourceArn ||
          typeof record.body !== 'string'
        )
          throw Error();
        const event = parseEvent(record.body);
        safe = {
          eventId: event.eventId,
          reservationId: event.data.reservationId,
        };
        await service.issue(event, signal);
        log({
          messageId: record.messageId!,
          ...safe,
          outcome: 'ISSUED_OR_REPLAYED',
        });
      } catch {
        failed.push({ itemIdentifier: record.messageId! });
        log({ messageId: record.messageId!, ...safe, outcome: 'RETRY' });
      }
    }
    return { batchItemFailures: failed };
  };
}
