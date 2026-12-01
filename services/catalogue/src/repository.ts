import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  GetCommand,
  QueryCommand,
} from '@aws-sdk/lib-dynamodb';
import { Agent } from 'node:http';
import {
  DependencyUnavailableError,
  encodeCursor,
  indexName,
  storedEvent,
  publicEvent,
  tableName,
  type EventRepository,
  type ListingKey,
} from './events.js';

export function databaseConfig(env: NodeJS.ProcessEnv) {
  if (env.CATALOGUE_TABLE_NAME !== tableName || !env.DYNAMODB_ENDPOINT)
    throw new DependencyUnavailableError();
  let url: URL;
  try {
    url = new URL(env.DYNAMODB_ENDPOINT);
  } catch {
    throw new DependencyUnavailableError();
  }
  const lambda = Boolean(env.AWS_LAMBDA_FUNCTION_NAME);
  const allowed = lambda
    ? ['localhost.localstack.cloud']
    : ['127.0.0.1', 'localhost', '[::1]'];
  if (
    url.protocol !== 'http:' ||
    url.port !== '4566' ||
    !allowed.includes(url.hostname) ||
    url.pathname !== '/' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new DependencyUnavailableError();
  return {
    table: tableName,
    endpoint: url.origin,
    location: lambda ? 'lambda' : 'native',
  };
}
export function documentClient(config: ReturnType<typeof databaseConfig>) {
  return DynamoDBDocumentClient.from(
    new DynamoDBClient({
      region: 'us-east-1',
      endpoint: config.endpoint,
      credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
      maxAttempts: 2,
      requestHandler: {
        connectionTimeout: 1000,
        requestTimeout: 2500,
        httpAgent: new Agent({ keepAlive: true, proxyEnv: {} }),
      },
    }),
  );
}
export function createRepository(
  client: Pick<DynamoDBDocumentClient, 'send'>,
  timeoutMs = 3000,
): EventRepository {
  if (timeoutMs < 1 || timeoutMs > 3000)
    throw new Error('Database deadline must be bounded');
  return {
    async list(limit: number, startKey?: ListingKey) {
      try {
        const result = await client.send(
          new QueryCommand({
            TableName: tableName,
            IndexName: indexName,
            KeyConditionExpression: '#status = :published',
            ExpressionAttributeNames: { '#status': 'publicationStatus' },
            ExpressionAttributeValues: { ':published': 'published' },
            Limit: limit,
            ScanIndexForward: true,
            ExclusiveStartKey: startKey,
          }),
          { abortSignal: AbortSignal.timeout(timeoutMs) },
        );
        if (!Array.isArray(result.Items)) throw new Error();
        const items = result.Items.map((value) => {
          const event = storedEvent(value);
          if (event.publicationStatus !== 'published') throw new Error();
          return publicEvent(event);
        });
        return {
          items,
          nextCursor:
            result.LastEvaluatedKey &&
            Object.keys(result.LastEvaluatedKey).length
              ? encodeCursor(result.LastEvaluatedKey)
              : null,
        };
      } catch {
        throw new DependencyUnavailableError();
      }
    },
    async get(eventId: string) {
      try {
        const result = await client.send(
          new GetCommand({
            TableName: tableName,
            Key: { eventId },
            ConsistentRead: true,
          }),
          { abortSignal: AbortSignal.timeout(timeoutMs) },
        );
        if (!result.Item) return undefined;
        const event = storedEvent(result.Item);
        return event.publicationStatus === 'published'
          ? publicEvent(event)
          : undefined;
      } catch {
        throw new DependencyUnavailableError();
      }
    },
  };
}
