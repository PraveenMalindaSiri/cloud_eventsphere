import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  UpdateCommand,
  TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb';
import { Agent } from 'node:http';
import { Agent as HttpsAgent } from 'node:https';
import { fromEnv, fromIni } from '@aws-sdk/credential-providers';
import path from 'node:path';
import type { CapacityStore } from './capacity-management.js';
import {
  ReservationError,
  capacityTable,
  reservationTable,
  capacityRow,
  confirmationRow,
  TransactionFailure,
  unavailable,
} from './model.js';

export function databaseConfig(env: NodeJS.ProcessEnv) {
  if (env.DEPLOYMENT_ENV === 'aws') {
    const region = env.DEPLOYMENT_REGION ?? '',
      prefix = env.DEPLOYMENT_PREFIX ?? '';
    if (
      !/^[a-z]{2}(?:-[a-z]+){1,2}-[1-9]$/.test(region) ||
      /^(cn-|us-gov-|us-iso)/.test(region) ||
      !/^eventsphere-[a-z0-9][a-z0-9-]{2,24}$/.test(prefix) ||
      env.RESERVATION_CAPACITY_TABLE !== `${prefix}-reservation-capacity` ||
      env.RESERVATION_TABLE_NAME !== `${prefix}-reservations` ||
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
      (!['reservation', 'reservation-publisher'].some(
        (name) => env.AWS_LAMBDA_FUNCTION_NAME === `${prefix}-${name}`,
      ) ||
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
      capacityTable: env.RESERVATION_CAPACITY_TABLE,
      reservationTable: env.RESERVATION_TABLE_NAME,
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
  return {
    mode: 'local' as const,
    endpoint: url.origin,
    location: lambda ? 'lambda' : 'native',
    region: 'us-east-1',
    capacityTable,
    reservationTable,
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
  tables = { capacityTable, reservationTable },
): CapacityStore {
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
  const configurationWrite = async (
    command: PutCommand | UpdateCommand,
    signal: AbortSignal,
  ) => {
    try {
      const options = {
        abortSignal: AbortSignal.any([signal, AbortSignal.timeout(2500)]),
      };
      if (command instanceof PutCommand)
        return await client.send(command, options);
      return await client.send(command, options);
    } catch (e) {
      if (e instanceof Error && e.name === 'ConditionalCheckFailedException')
        throw new ReservationError('CONFIGURATION_CONFLICT');
      throw unavailable();
    }
  };
  return {
    async initialise(row, signal) {
      await configurationWrite(
        new PutCommand({
          TableName: tables.capacityTable,
          Item: row,
          ConditionExpression: 'attribute_not_exists(eventId)',
        }),
        signal,
      );
    },
    async configure(old, total, state, now, signal) {
      return (
        await configurationWrite(
          new UpdateCommand({
            TableName: tables.capacityTable,
            Key: { eventId: old.eventId },
            UpdateExpression:
              'SET totalCapacity = :total, remainingCapacity = remainingCapacity + :delta, #state = :state, configurationVersion = :next, updatedAt = :now',
            ConditionExpression:
              'organiserId = :owner AND configurationVersion = :version AND totalCapacity = :oldTotal AND remainingCapacity >= :reduction AND remainingCapacity <= totalCapacity',
            ExpressionAttributeNames: { '#state': 'state' },
            ExpressionAttributeValues: {
              ':owner': old.organiserId,
              ':version': old.configurationVersion,
              ':oldTotal': old.totalCapacity,
              ':total': total,
              ':delta': total - old.totalCapacity,
              ':reduction': Math.max(0, old.totalCapacity - total),
              ':state': state,
              ':next': old.configurationVersion! + 1,
              ':now': now,
            },
            ReturnValues: 'ALL_NEW',
          }),
          signal,
        )
      ).Attributes;
    },
    async capacity(id, signal) {
      const row = await read(tables.capacityTable, { eventId: id }, signal);
      if (!row) return undefined;
      const parsed = capacityRow(row);
      if (parsed.eventId !== id) throw unavailable();
      return parsed;
    },
    async reservation(id, signal) {
      const row = await read(
        tables.reservationTable,
        { reservationId: id },
        signal,
      );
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
                  TableName: tables.capacityTable,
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
                  TableName: tables.reservationTable,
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
