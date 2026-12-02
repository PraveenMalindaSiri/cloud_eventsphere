import { databaseConfig, documentClient, createStore } from './store.js';
import { createTicketing } from './domain.js';
import { createConsumer } from './consumer.js';
import { unavailable } from './model.js';
let service: ReturnType<typeof createTicketing> | undefined;
export function liveService() {
  if (!service) {
    const c = databaseConfig(process.env);
    service = createTicketing({
      store: createStore(documentClient(c), c.table!, c.entryTable!),
    });
  }
  return service;
}
export function sourceQueueArn(env: NodeJS.ProcessEnv) {
  const c = databaseConfig(env),
    prefix = c.mode === 'local' ? 'eventsphere-local' : env.DEPLOYMENT_PREFIX,
    account = c.mode === 'local' ? '000000000000' : env.DEPLOYMENT_ACCOUNT_ID;
  if (!account || !/^\d{12}$/.test(account)) throw unavailable();
  const expected = `arn:aws:sqs:${c.region}:${account}:${prefix}-reservation-confirmed`;
  if (env.RESERVATION_QUEUE_ARN !== expected) throw unavailable();
  return expected;
}
export function consume(
  records: Parameters<ReturnType<typeof createConsumer>>[0],
) {
  return createConsumer(liveService(), sourceQueueArn(process.env), (entry) =>
    console.info(JSON.stringify({ component: 'ticketing', ...entry })),
  )(records);
}
