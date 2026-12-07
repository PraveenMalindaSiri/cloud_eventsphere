import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  GetCommand,
  QueryCommand,
} from '@aws-sdk/lib-dynamodb';
import { Agent as HttpsAgent } from 'node:https';
import { fromEnv, fromIni } from '@aws-sdk/credential-providers';
import path from 'node:path';
import {
  DependencyUnavailableError,
  encodeCursor,
  indexName,
  storedEvent,
  publicEvent,
  type EventRepository,
  type ListingKey,
} from './events.js';

export function databaseConfig(env: NodeJS.ProcessEnv) {
  if (env.DEPLOYMENT_ENV === 'aws') {
    const region = env.DEPLOYMENT_REGION ?? '',
      prefix = env.DEPLOYMENT_PREFIX ?? '';
    if (
      !/^[a-z]{2}(?:-[a-z]+){1,2}-[1-9]$/.test(region) ||
      /^(cn-|us-gov-|us-iso)/.test(region) ||
      !/^eventsphere-[a-z0-9][a-z0-9-]{2,24}$/.test(prefix) ||
      env.CATALOGUE_TABLE_NAME !== `${prefix}-catalogue-events` ||
      env.DYNAMODB_ENDPOINT ||
      Object.keys(env).some(
        (key) => key.startsWith('AWS_ENDPOINT_URL') && env[key],
      ) ||
      env.AWS_ACCESS_KEY_ID === 'test' ||
      (env.AWS_REGION && env.AWS_REGION !== region)
    )
      throw new DependencyUnavailableError();
    const lambda = Boolean(env.AWS_LAMBDA_FUNCTION_NAME);
    if (
      lambda &&
      (env.AWS_LAMBDA_FUNCTION_NAME !== `${prefix}-catalogue` ||
        !env.AWS_ACCESS_KEY_ID ||
        !env.AWS_SECRET_ACCESS_KEY ||
        !env.AWS_SESSION_TOKEN)
    )
      throw new DependencyUnavailableError();
    if (
      !lambda &&
      (env.AWS_PROFILE !== 'eventsphere-pilot' ||
        env.AWS_SHARED_CREDENTIALS_FILE !==
          path.resolve('.local/aws/credentials') ||
        env.AWS_CONFIG_FILE !== path.resolve('.local/aws/config'))
    )
      throw new DependencyUnavailableError();
    return {
      mode: 'aws' as const,
      table: env.CATALOGUE_TABLE_NAME,
      region,
      location: lambda ? 'lambda' : 'native',
      credentials: lambda
        ? fromEnv()
        : fromIni({
            profile: 'eventsphere-pilot',
            filepath: env.AWS_SHARED_CREDENTIALS_FILE,
            configFilepath: env.AWS_CONFIG_FILE,
          }),
    };
  }
  throw new DependencyUnavailableError();
}

export function documentClient(config: ReturnType<typeof databaseConfig>) {
  return DynamoDBDocumentClient.from(
    new DynamoDBClient({
      region: config.region,
      credentials: config.credentials,
      maxAttempts: 2,
      requestHandler: {
        connectionTimeout: 1000,
        requestTimeout: 2500,
        httpsAgent: new HttpsAgent({
          keepAlive: true,
          proxyEnv: {},
          rejectUnauthorized: true,
        }),
      },
    }),
  );
}
export function createRepository(
  client: Pick<DynamoDBDocumentClient, 'send'>,
  timeoutMs = 3000,
  selectedTable: string,
): EventRepository {
  if (timeoutMs < 1 || timeoutMs > 3000)
    throw new Error('Database deadline must be bounded');
  return {
    async list(limit: number, startKey?: ListingKey) {
      try {
        const result = await client.send(
          new QueryCommand({
            TableName: selectedTable,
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
            TableName: selectedTable,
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
