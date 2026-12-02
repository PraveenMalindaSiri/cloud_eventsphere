import { createHash } from 'node:crypto';
import {
  QueryCommand,
  GetCommand,
  UpdateCommand,
  type DynamoDBDocumentClient,
} from '@aws-sdk/lib-dynamodb';
import { SendMessageCommand, type SQSClient } from '@aws-sdk/client-sqs';
import { confirmedEvent, publicationIndex } from './publication.js';

export function publisherStore(
  client: Pick<DynamoDBDocumentClient, 'send'>,
  table: string,
) {
  const options = (signal: AbortSignal) => ({
    abortSignal: AbortSignal.any([signal, AbortSignal.timeout(1500)]),
  });
  return {
    async pending(signal: AbortSignal) {
      return (
        (
          await client.send(
            new QueryCommand({
              TableName: table,
              IndexName: publicationIndex,
              KeyConditionExpression: 'publicationState = :pending',
              ExpressionAttributeValues: { ':pending': 'PENDING' },
              ProjectionExpression: 'reservationId',
              Limit: 5,
            }),
            options(signal),
          )
        ).Items ?? []
      );
    },
    async read(id: string, signal: AbortSignal) {
      return (
        await client.send(
          new GetCommand({
            TableName: table,
            Key: { reservationId: id },
            ConsistentRead: true,
          }),
          options(signal),
        )
      ).Item;
    },
    async mark(
      id: string,
      row: Record<string, unknown>,
      blocked: boolean,
      signal: AbortSignal,
    ) {
      await client.send(
        new UpdateCommand({
          TableName: table,
          Key: { reservationId: id },
          UpdateExpression: blocked
            ? 'SET publicationState = :state, publicationError = :error REMOVE pendingKey, publishedAt'
            : 'SET publicationState = :state, publishedAt = :now REMOVE pendingKey, publicationError',
          ConditionExpression:
            'publicationState = :pending AND ' +
            (row.pendingKey === undefined
              ? 'attribute_not_exists(pendingKey)'
              : 'pendingKey = :key') +
            (blocked ? '' : ' AND fingerprint = :fingerprint'),
          ExpressionAttributeValues: {
            ':state': blocked ? 'BLOCKED' : 'SENT',
            ':pending': 'PENDING',
            ...(row.pendingKey === undefined ? {} : { ':key': row.pendingKey }),
            ...(blocked
              ? { ':error': 'INVALID_CONFIRMATION' }
              : {
                  ':now': new Date().toISOString(),
                  ':fingerprint': row.fingerprint,
                }),
          },
        }),
        options(signal),
      );
    },
  };
}
export function createPublisher({
  store,
  send,
  log = () => {},
  budgetMs = 10000,
}: {
  store: ReturnType<typeof publisherStore>;
  send: (body: string, signal: AbortSignal) => Promise<void>;
  log?: (entry: { reservationId: string; outcome: string }) => void;
  budgetMs?: number;
}) {
  if (budgetMs < 1 || budgetMs > 10000)
    throw Error('Publisher deadline must be bounded');
  return async () => {
    const signal = AbortSignal.timeout(budgetMs),
      end = Date.now() + budgetMs;
    const result = { sent: 0, blocked: 0, retry: 0, skipped: 0 };
    const candidates = await store.pending(signal);
    for (const candidate of candidates.slice(0, 5)) {
      if (signal.aborted || end - Date.now() < Math.min(2000, budgetMs / 2))
        break;
      const id = candidate.reservationId;
      if (typeof id !== 'string') {
        result.skipped++;
        continue;
      }
      const safeId = /^res_[a-f0-9]{64}$/.test(id)
        ? id
        : 'invalid_' +
          createHash('sha256').update(id).digest('hex').slice(0, 16);
      try {
        const row = await store.read(id, signal);
        if (!row || row.publicationState !== 'PENDING') {
          result.skipped++;
          continue;
        }
        let event;
        try {
          event = confirmedEvent(row);
        } catch {
          await store.mark(id, row, true, signal);
          result.blocked++;
          log({
            reservationId: safeId,
            outcome: 'BLOCKED_INVALID_CONFIRMATION',
          });
          continue;
        }
        await send(JSON.stringify(event), signal);
        await store.mark(id, row, false, signal);
        result.sent++;
        log({ reservationId: safeId, outcome: 'SENT' });
      } catch {
        result.retry++;
        log({ reservationId: safeId, outcome: 'RETRY' });
      }
    }
    return result;
  };
}
export function sqsSender(client: Pick<SQSClient, 'send'>, queueUrl: string) {
  return async (body: string, signal: AbortSignal) => {
    await client.send(
      new SendMessageCommand({ QueueUrl: queueUrl, MessageBody: body }),
      { abortSignal: AbortSignal.any([signal, AbortSignal.timeout(1500)]) },
    );
  };
}
