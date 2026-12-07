import { SQSClient } from '@aws-sdk/client-sqs';
import { Agent as HttpsAgent } from 'node:https';
import { unavailable } from './model.js';
import { databaseConfig } from './store.js';

export function queueConfig(env: NodeJS.ProcessEnv) {
  const db = databaseConfig(env),
    prefix = env.DEPLOYMENT_PREFIX!;
  const account = env.DEPLOYMENT_ACCOUNT_ID;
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
  if (
    env.SQS_ENDPOINT ||
    url.origin !== `https://sqs.${db.region}.amazonaws.com` ||
    url.pathname !== `/${account}/${prefix}-reservation-confirmed`
  )
    throw unavailable();
  return {
    ...db,
    queueUrl: url.href,
    queueArn: arn,
  };
}
export function queueClient(config: ReturnType<typeof queueConfig>) {
  return new SQSClient({
    region: config.region,
    useQueueUrlAsEndpoint: false,
    credentials: config.credentials,
    maxAttempts: 1,
    requestHandler: {
      connectionTimeout: 700,
      requestTimeout: 1500,
      httpsAgent: new HttpsAgent({
        keepAlive: true,
        proxyEnv: {},
        rejectUnauthorized: true,
      }),
    },
  });
}
