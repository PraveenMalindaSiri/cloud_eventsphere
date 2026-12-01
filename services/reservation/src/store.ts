import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  GetCommand,
  TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb';
import { Agent } from 'node:http';
import {
  capacityTable,
  reservationTable,
  capacityRow,
  confirmationRow,
  TransactionFailure,
  unavailable,
  type Store,
} from './model.js';

export function databaseConfig(env: NodeJS.ProcessEnv) {
  if (
    env.RESERVATION_CAPACITY_TABLE !== capacityTable ||
    env.RESERVATION_TABLE_NAME !== reservationTable ||
    !env.DYNAMODB_ENDPOINT
  )
    throw unavailable();
  let url: URL;
  try {
    url = new URL(env.DYNAMODB_ENDPOINT);
  } catch {
    throw unavailable();
  }
  const lambda = Boolean(env.AWS_LAMBDA_FUNCTION_NAME);
  if (
    url.protocol !== 'http:' ||
    url.port !== '4566' ||
    !(
      lambda
        ? ['localhost.localstack.cloud']
        : ['127.0.0.1', 'localhost', '[::1]']
    ).includes(url.hostname) ||
    url.pathname !== '/' ||
    url.search ||
    url.hash ||
    url.username ||
    url.password
  )
    throw unavailable();
  return { endpoint: url.origin, location: lambda ? 'lambda' : 'native' };
}
export function documentClient(config: ReturnType<typeof databaseConfig>) {
  return DynamoDBDocumentClient.from(
    new DynamoDBClient({
      region: 'us-east-1',
      endpoint: config.endpoint,
      credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
      maxAttempts: 1,
      requestHandler: {
        connectionTimeout: 700,
        requestTimeout: 2000,
        httpAgent: new Agent({ keepAlive: true, proxyEnv: {} }),
      },
    }),
  );
}
export function createStore(
  client: Pick<DynamoDBDocumentClient, 'send'>,
): Store {
  const read = async (
    table: string,
    key: Record<string, string>,
    signal: AbortSignal,
  ) => {
    try {
      return (
        await client.send(
          new GetCommand({ TableName: table, Key: key, ConsistentRead: true }),
          { abortSignal: AbortSignal.any([signal, AbortSignal.timeout(2500)]) },
        )
      ).Item;
    } catch {
      throw unavailable();
    }
  };
  return {
    async capacity(id, signal) {
      const row = await read(capacityTable, { eventId: id }, signal);
      if (!row) return undefined;
      const parsed = capacityRow(row);
      if (parsed.eventId !== id) throw unavailable();
      return parsed;
    },
    async reservation(id, signal) {
      const row = await read(reservationTable, { reservationId: id }, signal);
      if (!row) return undefined;
      const parsed = confirmationRow(row);
      if (parsed.reservationId !== id) throw unavailable();
      return parsed;
    },
    async confirm(record, signal) {
      try {
        await client.send(
          new TransactWriteCommand({
            TransactItems: [
              {
                Update: {
                  TableName: capacityTable,
                  Key: { eventId: record.eventId },
                  UpdateExpression:
                    'SET remainingCapacity = remainingCapacity - :quantity, updatedAt = :now',
                  ConditionExpression:
                    'attribute_exists(eventId) AND #state = :open AND remainingCapacity >= :quantity AND remainingCapacity <= totalCapacity AND totalCapacity >= :quantity',
                  ExpressionAttributeNames: { '#state': 'state' },
                  ExpressionAttributeValues: {
                    ':quantity': record.quantity,
                    ':now': record.createdAt,
                    ':open': 'open',
                  },
                },
              },
              {
                Put: {
                  TableName: reservationTable,
                  Item: record,
                  ConditionExpression: 'attribute_not_exists(reservationId)',
                },
              },
            ],
          }),
          { abortSignal: AbortSignal.any([signal, AbortSignal.timeout(1500)]) },
        );
      } catch (error) {
        const reasons =
          typeof error === 'object' &&
          error !== null &&
          'CancellationReasons' in error &&
          Array.isArray(error.CancellationReasons)
            ? error.CancellationReasons.map((reason) =>
                typeof reason?.Code === 'string' ? reason.Code : 'Unknown',
              )
            : [];
        throw new TransactionFailure(reasons);
      }
    },
  };
}
