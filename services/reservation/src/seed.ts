import {
  GetCommand,
  PutCommand,
  type DynamoDBDocumentClient,
} from '@aws-sdk/lib-dynamodb';
import { capacityRow, capacityTable, type Capacity } from './model.js';

export async function seedInventory(
  client: Pick<DynamoDBDocumentClient, 'send'>,
  fixture: unknown,
  selectedTable = capacityTable,
) {
  if (!Array.isArray(fixture) || fixture.length < 1 || fixture.length > 6)
    throw new Error('Invalid inventory fixture');
  const rows = fixture.map((value) => {
    const row = capacityRow(value);
    if (
      Object.keys(row).sort().join() !==
        'createdAt,eventId,remainingCapacity,state,totalCapacity,updatedAt' ||
      row.remainingCapacity !== row.totalCapacity ||
      row.state !== 'open'
    )
      throw new Error('Invalid initial inventory');
    return row;
  });
  if (new Set(rows.map((row) => row.eventId)).size !== rows.length)
    throw new Error('Duplicate fixture IDs');
  const result = {
    inserted: 0,
    unchanged: 0,
    conflicts: [] as string[],
    failed: [] as string[],
  };
  for (const row of rows) {
    try {
      await client.send(
        new PutCommand({
          TableName: selectedTable,
          Item: row,
          ConditionExpression: 'attribute_not_exists(eventId)',
        }),
        { abortSignal: AbortSignal.timeout(2500) },
      );
      result.inserted++;
    } catch (error) {
      if (
        error instanceof Error &&
        error.name === 'ConditionalCheckFailedException'
      ) {
        try {
          const current = capacityRow(
            (
              await client.send(
                new GetCommand({
                  TableName: selectedTable,
                  Key: { eventId: row.eventId },
                  ConsistentRead: true,
                }),
                { abortSignal: AbortSignal.timeout(2500) },
              )
            ).Item,
          );
          if (
            current.eventId === row.eventId &&
            current.totalCapacity === row.totalCapacity &&
            current.createdAt === row.createdAt
          )
            result.unchanged++;
          else result.conflicts.push(row.eventId);
        } catch {
          result.failed.push(row.eventId);
        }
      } else result.failed.push(row.eventId);
    }
  }
  return result;
}
export const initialCapacity = (
  eventId: string,
  totalCapacity: number,
  now: string,
): Capacity => ({
  eventId,
  totalCapacity,
  remainingCapacity: totalCapacity,
  state: 'open',
  createdAt: now,
  updatedAt: now,
});
