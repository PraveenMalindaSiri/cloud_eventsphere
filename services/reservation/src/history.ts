import { createHash } from 'node:crypto';
import {
  QueryCommand,
  type DynamoDBDocumentClient,
} from '@aws-sdk/lib-dynamodb';
import {
  attendee,
  eventId,
  ReservationError,
  unavailable,
  utc,
  type Principal,
} from './model.js';

export const historyIndex = 'attendee-by-created';
export type ReservationSummary = {
  reservationId: string;
  eventId: string;
  quantity: number;
  status: 'confirmed';
  createdAt: string;
};
type HistoryKey = {
  reservationId: string;
  attendeeSubject: string;
  createdAt: string;
};
const ownerDigest = (subject: string) =>
  createHash('sha256').update(subject).digest('hex');
const bad = () => new ReservationError('BAD_REQUEST');
function key(value: unknown, owner: string): HistoryKey {
  const row = value as HistoryKey;
  if (
    !row ||
    Object.keys(row).sort().join() !==
      'attendeeSubject,createdAt,reservationId' ||
    row.attendeeSubject !== owner ||
    !/^res_[a-f0-9]{64}$/.test(row.reservationId) ||
    !utc(row.createdAt)
  )
    throw bad();
  return {
    reservationId: row.reservationId,
    attendeeSubject: owner,
    createdAt: row.createdAt,
  };
}
export function historyCursor(value: unknown, owner: string) {
  const row = key(value, owner);
  return Buffer.from(
    JSON.stringify({
      v: 1,
      scope: historyIndex,
      owner: ownerDigest(owner),
      key: { reservationId: row.reservationId, createdAt: row.createdAt },
    }),
  ).toString('base64url');
}
export function historyInput(query: Record<string, unknown>, owner: string) {
  if (
    !query ||
    Object.keys(query).some((k) => !['limit', 'cursor'].includes(k)) ||
    (query.limit !== undefined &&
      (typeof query.limit !== 'string' ||
        !/^(?:[1-9]|1[0-9]|20)$/.test(query.limit)))
  )
    throw bad();
  let start: HistoryKey | undefined;
  if (query.cursor !== undefined) {
    try {
      if (
        typeof query.cursor !== 'string' ||
        !/^[A-Za-z0-9_-]{1,1024}$/.test(query.cursor)
      )
        throw bad();
      const bytes = Buffer.from(query.cursor, 'base64url');
      if (bytes.toString('base64url') !== query.cursor) throw bad();
      const decoded = JSON.parse(bytes.toString());
      if (
        !decoded ||
        Object.keys(decoded).sort().join() !== 'key,owner,scope,v' ||
        decoded.v !== 1 ||
        decoded.scope !== historyIndex ||
        decoded.owner !== ownerDigest(owner) ||
        !decoded.key ||
        Object.keys(decoded.key).sort().join() !== 'createdAt,reservationId'
      )
        throw bad();
      start = key({ ...decoded.key, attendeeSubject: owner }, owner);
      if (historyCursor(start, owner) !== query.cursor) throw bad();
    } catch {
      throw bad();
    }
  }
  return { limit: query.limit === undefined ? 10 : Number(query.limit), start };
}
export function historySummary(
  value: unknown,
  owner: string,
): ReservationSummary {
  const row = value as ReservationSummary & { attendeeSubject: string };
  if (
    !row ||
    row.attendeeSubject !== owner ||
    !/^res_[a-f0-9]{64}$/.test(row.reservationId) ||
    !utc(row.createdAt) ||
    !Number.isInteger(row.quantity) ||
    row.quantity < 1 ||
    row.quantity > 10 ||
    row.status !== 'confirmed'
  )
    throw unavailable();
  let id: string;
  try {
    id = eventId(row.eventId);
  } catch {
    throw unavailable();
  }
  return {
    reservationId: row.reservationId,
    eventId: id,
    quantity: row.quantity,
    status: 'confirmed',
    createdAt: row.createdAt,
  };
}
export function createHistoryService(
  client: Pick<DynamoDBDocumentClient, 'send'>,
  table: string,
) {
  return {
    async list(principal: Principal, query: Record<string, unknown>) {
      const owner = attendee(principal),
        input = historyInput(query, owner);
      try {
        const response = await client.send(
          new QueryCommand({
            TableName: table,
            IndexName: historyIndex,
            KeyConditionExpression: '#owner = :owner',
            ExpressionAttributeNames: {
              '#owner': 'attendeeSubject',
              '#id': 'reservationId',
              '#event': 'eventId',
              '#quantity': 'quantity',
              '#status': 'status',
              '#created': 'createdAt',
            },
            ExpressionAttributeValues: { ':owner': owner },
            ProjectionExpression:
              '#owner, #id, #event, #quantity, #status, #created',
            Limit: input.limit,
            ScanIndexForward: false,
            ConsistentRead: false,
            ...(input.start ? { ExclusiveStartKey: input.start } : {}),
          }),
          { abortSignal: AbortSignal.timeout(2500) },
        );
        if (
          !Array.isArray(response.Items ?? []) ||
          (response.Items?.length ?? 0) > input.limit
        )
          throw unavailable();
        return {
          items: (response.Items ?? []).map((row) =>
            historySummary(row, owner),
          ),
          nextCursor: response.LastEvaluatedKey
            ? historyCursor(response.LastEvaluatedKey, owner)
            : null,
        };
      } catch {
        throw unavailable();
      }
    },
  };
}
export type HistoryService = ReturnType<typeof createHistoryService>;
