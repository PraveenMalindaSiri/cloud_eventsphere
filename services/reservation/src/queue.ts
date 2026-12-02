import { SQSClient } from '@aws-sdk/client-sqs';
import { Agent } from 'node:http';
import { Agent as HttpsAgent } from 'node:https';
import { unavailable } from './model.js';
import { databaseConfig } from './store.js';

export function queueConfig(env: NodeJS.ProcessEnv) {
  const db = databaseConfig(env),
    prefix = db.mode === 'local' ? 'eventsphere-local' : env.DEPLOYMENT_PREFIX!;
  const account =
    db.mode === 'local' ? '000000000000' : env.DEPLOYMENT_ACCOUNT_ID;
  if (!account || !/^\d{12}$/.test(account)) throw unavailable();
  const arn = `arn:aws:sqs:${db.region}:${account}:${prefix}-reservation-confirmed`;
  if (env.RESERVATION_QUEUE_ARN !== arn) throw unavailable();
  let url: URL;
  try {
    url = new URL(env.RESERVATION_QUEUE_URL ?? '');
  } catch {
    throw unavailable();
  }
  if (url.username || url.password || url.search || url.hash)
    throw unavailable();
  if (db.mode === 'aws') {
    if (
      env.SQS_ENDPOINT ||
      url.origin !== `https://sqs.${db.region}.amazonaws.com` ||
      url.pathname !== `/${account}/${prefix}-reservation-confirmed`
    )
      throw unavailable();
  } else {
    const host =
      db.location === 'lambda' ? 'localhost.localstack.cloud' : '127.0.0.1';
    if (
      env.SQS_ENDPOINT !== `http://${host}:4566` ||
      url.origin !== env.SQS_ENDPOINT ||
      url.pathname !== `/${account}/${prefix}-reservation-confirmed`
    )
      throw unavailable();
  }
  return {
    ...db,
    queueUrl: url.href,
    queueArn: arn,
    sqsEndpoint: db.mode === 'local' ? env.SQS_ENDPOINT : undefined,
  };
}
export function queueClient(config: ReturnType<typeof queueConfig>) {
  return new SQSClient({
    region: config.region,
    endpoint: config.sqsEndpoint,
    useQueueUrlAsEndpoint: false,
    credentials: config.credentials,
    maxAttempts: 1,
    requestHandler: {
      connectionTimeout: 700,
      requestTimeout: 1500,
      httpAgent: new Agent({ keepAlive: true, proxyEnv: {} }),
      httpsAgent: new HttpsAgent({
        keepAlive: true,
        proxyEnv: {},
        rejectUnauthorized: true,
      }),
    },
  });
}
