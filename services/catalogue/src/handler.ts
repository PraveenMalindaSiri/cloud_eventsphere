import awsLambdaFastify from '@fastify/aws-lambda';
import { buildApp } from './app.js';
import { liveRepository } from './runtime.js';

// The adapter must decorate the app before ready(). No sockets or cloud clients.
const app = buildApp({ logger: true, repository: liveRepository });
const proxy = awsLambdaFastify(app);
const ready = app.ready();
export const handler: typeof proxy = async (event, context) => {
  await ready;
  return proxy(event, context);
};
