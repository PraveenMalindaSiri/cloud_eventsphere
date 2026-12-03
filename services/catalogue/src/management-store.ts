import {
  GetCommand,
  PutCommand,
  QueryCommand,
  UpdateCommand,
  type DynamoDBDocumentClient,
} from '@aws-sdk/lib-dynamodb';
import {
  ManagementError,
  unavailable,
  ownerIndex,
  type ManagementStore,
} from './management.js';
export function createManagementStore(
  db: Pick<DynamoDBDocumentClient, 'send'>,
  table: string,
): ManagementStore {
  const send = async (
    c: GetCommand | PutCommand | QueryCommand | UpdateCommand,
    signal = AbortSignal.timeout(3000),
  ): Promise<{
    Item?: Record<string, unknown>;
    Items?: Record<string, unknown>[];
    LastEvaluatedKey?: Record<string, unknown>;
    Attributes?: Record<string, unknown>;
  }> => {
    try {
      if (c instanceof GetCommand)
        return await db.send(c, { abortSignal: signal });
      if (c instanceof PutCommand)
        return await db.send(c, { abortSignal: signal });
      if (c instanceof QueryCommand)
        return await db.send(c, { abortSignal: signal });
      return await db.send(c, { abortSignal: signal });
    } catch (e) {
      if (e instanceof Error && e.name === 'ConditionalCheckFailedException')
        throw new ManagementError('VERSION_CONFLICT');
      throw unavailable();
    }
  };
  return {
    async read(id, signal) {
      return (
        await send(
          new GetCommand({
            TableName: table,
            Key: { eventId: id },
            ConsistentRead: true,
          }),
          signal,
        )
      ).Item;
    },
    async list(owner, limit, key) {
      const r = await send(
        new QueryCommand({
          TableName: table,
          IndexName: ownerIndex,
          KeyConditionExpression: 'organiserId = :owner',
          ExpressionAttributeValues: { ':owner': owner },
          Limit: limit,
          ExclusiveStartKey: key,
          ScanIndexForward: true,
        }),
      );
      if (!Array.isArray(r.Items)) throw unavailable();
      return { items: r.Items, key: r.LastEvaluatedKey };
    },
    async insert(row, signal) {
      await send(
        new PutCommand({
          TableName: table,
          Item: row,
          ConditionExpression: 'attribute_not_exists(eventId)',
        }),
        signal,
      );
    },
    async edit(old, fields, signal) {
      const names: Record<string, string> = {
          '#version': 'version',
          '#publication': 'publicationStatus',
        },
        values: Record<string, unknown> = {
          ':owner': old.organiserId,
          ':version': old.version,
          ':draft': 'draft',
          ':next': old.version! + 1,
        },
        sets = ['#version = :next'];
      for (const [i, [name, value]] of Object.entries(fields).entries()) {
        names['#f' + i] = name;
        values[':f' + i] = value;
        sets.push('#f' + i + ' = :f' + i);
      }
      return (
        await send(
          new UpdateCommand({
            TableName: table,
            Key: { eventId: old.eventId },
            UpdateExpression: 'SET ' + sets.join(', '),
            ConditionExpression:
              'organiserId = :owner AND #version = :version AND #publication = :draft',
            ExpressionAttributeNames: names,
            ExpressionAttributeValues: values,
            ReturnValues: 'ALL_NEW',
          }),
          signal,
        )
      ).Attributes;
    },
  };
}
