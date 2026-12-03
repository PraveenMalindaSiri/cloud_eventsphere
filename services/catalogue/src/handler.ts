import awsLambdaFastify from '@fastify/aws-lambda';
import { buildApp } from './app.js';
import { authenticateRequest } from './access.js';
import { liveManagement, liveRepository } from './runtime.js';

// The adapter must decorate the app before ready(). No sockets or cloud clients.
const app = buildApp({
  logger: true,
  repository: liveRepository,
  management: liveManagement,
  mode: process.env.DEPLOYMENT_ENV === 'aws' ? 'aws' : 'local',
  authenticate: authenticateRequest,
});
const proxy = awsLambdaFastify(app);
const ready = app.ready();
export const handler: typeof proxy = async (event, context) => {
  await ready;
  return proxy(event, context);
};
