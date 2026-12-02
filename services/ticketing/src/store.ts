import { unavailable, type TicketSet } from './model.js';
import type { EntryStore } from './entry.js';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb';
import { Agent } from 'node:http';
import { Agent as HttpsAgent } from 'node:https';
import { fromEnv, fromIni } from '@aws-sdk/credential-providers';
import path from 'node:path';

export function databaseConfig(env: NodeJS.ProcessEnv) {
  if (env.DEPLOYMENT_ENV === 'aws') {
    const region = env.DEPLOYMENT_REGION ?? '',
      prefix = env.DEPLOYMENT_PREFIX ?? '';
    if (
      !/^[a-z]{2}(?:-[a-z]+){1,2}-[1-9]$/.test(region) ||
      /^(cn-|us-gov-|us-iso)/.test(region) ||
      !/^eventsphere-[a-z0-9][a-z0-9-]{2,24}$/.test(prefix) ||
      env.TICKETING_TABLE_NAME !== `${prefix}-ticket-sets` ||
      env.TICKETING_ENTRY_TABLE_NAME !== `${prefix}-ticket-entries` ||
      env.DYNAMODB_ENDPOINT ||
      Object.keys(env).some(
        (key) => key.startsWith('AWS_ENDPOINT_URL') && env[key],
      ) ||
      env.AWS_ACCESS_KEY_ID === 'test' ||
      (env.AWS_REGION && env.AWS_REGION !== region)
    )
      throw unavailable();
    const lambda = Boolean(env.AWS_LAMBDA_FUNCTION_NAME);
    if (
      lambda &&
      (env.AWS_LAMBDA_FUNCTION_NAME !== `${prefix}-ticketing` ||
        !env.AWS_ACCESS_KEY_ID ||
        !env.AWS_SECRET_ACCESS_KEY ||
        !env.AWS_SESSION_TOKEN)
    )
      throw unavailable();
    if (
      !lambda &&
      (env.AWS_PROFILE !== 'eventsphere-pilot' ||
        env.AWS_SHARED_CREDENTIALS_FILE !==
          path.resolve('.local/aws/credentials') ||
        env.AWS_CONFIG_FILE !== path.resolve('.local/aws/config'))
    )
      throw unavailable();
    return {
      mode: 'aws' as const,
      endpoint: undefined,
      region,
      location: lambda ? 'lambda' : 'native',
      table: env.TICKETING_TABLE_NAME,
      entryTable: env.TICKETING_ENTRY_TABLE_NAME,
      credentials: lambda
        ? fromEnv()
        : fromIni({
            profile: 'eventsphere-pilot',
            filepath: env.AWS_SHARED_CREDENTIALS_FILE,
            configFilepath: env.AWS_CONFIG_FILE,
          }),
    };
  }
  if (env.DEPLOYMENT_ENV !== 'local') throw unavailable();
  if (
    env.TICKETING_TABLE_NAME !== 'eventsphere-local-ticket-sets' ||
    env.TICKETING_ENTRY_TABLE_NAME !== 'eventsphere-local-ticket-entries' ||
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
  return {
    mode: 'local' as const,
    endpoint: url.origin,
    location: lambda ? 'lambda' : 'native',
    region: 'us-east-1',
    table: 'eventsphere-local-ticket-sets',
    entryTable: 'eventsphere-local-ticket-entries',
    credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
  };
}
export function documentClient(config: ReturnType<typeof databaseConfig>) {
  return DynamoDBDocumentClient.from(
    new DynamoDBClient({
      region: config.region,
      endpoint: config.endpoint,
      credentials: config.credentials,
      maxAttempts: 1,
      requestHandler: {
        connectionTimeout: 700,
        requestTimeout: 2000,
        httpAgent: new Agent({ keepAlive: true, proxyEnv: {} }),
        httpsAgent: new HttpsAgent({
          keepAlive: true,
          proxyEnv: {},
          rejectUnauthorized: true,
        }),
      },
    }),
  );
}
export function createStore(
  client: Pick<DynamoDBDocumentClient, 'send'>,
  table: string,
  entryTable?: string,
): EntryStore {
  return {
    async readEntry(id, signal) {
      if (!entryTable) throw unavailable();
      return (
        await client.send(
          new GetCommand({
            TableName: entryTable,
            Key: { ticketId: id },
            ConsistentRead: true,
          }),
          { abortSignal: AbortSignal.any([signal, AbortSignal.timeout(2500)]) },
        )
      ).Item;
    },
    async accept(row, index, entry, signal) {
      if (!entryTable) throw unavailable();
      const position = 'tickets[' + index + ']';
      await client.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: table,
                Key: { reservationId: row.reservationId },
                UpdateExpression:
                  'SET ' +
                  position +
                  '.#status = :used, ' +
                  position +
                  '.usedAt = :time',
                ConditionExpression:
                  'sourceFingerprint = :fingerprint AND ' +
                  position +
                  '.ticketId = :ticket AND (attribute_not_exists(' +
                  position +
                  '.#status) OR ' +
                  position +
                  '.#status = :issued) AND attribute_not_exists(' +
                  position +
                  '.usedAt)',
                ExpressionAttributeNames: { '#status': 'status' },
                ExpressionAttributeValues: {
                  ':used': 'used',
                  ':issued': 'issued',
                  ':time': entry.acceptedAt,
                  ':fingerprint': row.sourceFingerprint,
                  ':ticket': entry.ticketId,
                },
              },
            },
            {
              Put: {
                TableName: entryTable,
                Item: entry,
                ConditionExpression: 'attribute_not_exists(ticketId)',
              },
            },
          ],
        }),
        { abortSignal: AbortSignal.any([signal, AbortSignal.timeout(2500)]) },
      );
    },
    async read(id, signal) {
      try {
        return (
          await client.send(
            new GetCommand({
              TableName: table,
              Key: { reservationId: id },
              ConsistentRead: true,
            }),
            {
              abortSignal: AbortSignal.any([signal, AbortSignal.timeout(2500)]),
            },
          )
        ).Item;
      } catch {
        throw unavailable();
      }
    },
    async insert(item: TicketSet, signal) {
      await client.send(
        new PutCommand({
          TableName: table,
          Item: item,
          ConditionExpression: 'attribute_not_exists(reservationId)',
        }),
        { abortSignal: AbortSignal.any([signal, AbortSignal.timeout(2500)]) },
      );
    },
  };
}
