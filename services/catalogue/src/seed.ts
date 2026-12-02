import {
  GetCommand,
  PutCommand,
  type DynamoDBDocumentClient,
} from '@aws-sdk/lib-dynamodb';
import { isDeepStrictEqual } from 'node:util';
import { storedEvent, tableName } from './events.js';

export async function seedFixtures(
  client: Pick<DynamoDBDocumentClient, 'send'>,
  fixtures: unknown,
  selectedTable = tableName,
) {
  if (!Array.isArray(fixtures) || fixtures.length !== 8)
    throw new Error('Expected eight synthetic event fixtures');
  const events = fixtures.map((value) => {
    const event = storedEvent(value);
    if (!isDeepStrictEqual(value, event))
      throw new Error('Unexpected fixture fields');
    return event;
  });
  if (
    new Set(events.map((event) => event.eventId)).size !== events.length ||
    events.filter((event) => event.publicationStatus === 'published').length !==
      6
  )
    throw new Error('Fixture IDs/status counts invalid');
  const result = {
    inserted: 0,
    unchanged: 0,
    conflicts: [] as string[],
    failed: [] as string[],
  };
  for (const event of events) {
    try {
      await client.send(
        new PutCommand({
          TableName: selectedTable,
          Item: event,
          ConditionExpression: 'attribute_not_exists(eventId)',
        }),
        { abortSignal: AbortSignal.timeout(3000) },
      );
      result.inserted++;
    } catch (error) {
      if (
        error instanceof Error &&
        error.name === 'ConditionalCheckFailedException'
      ) {
        try {
          const current = await client.send(
            new GetCommand({
              TableName: selectedTable,
              Key: { eventId: event.eventId },
              ConsistentRead: true,
            }),
            { abortSignal: AbortSignal.timeout(3000) },
          );
          if (isDeepStrictEqual(current.Item, event)) result.unchanged++;
          else result.conflicts.push(event.eventId);
        } catch {
          result.failed.push(event.eventId);
        }
      } else result.failed.push(event.eventId);
    }
  }
  return result;
}
