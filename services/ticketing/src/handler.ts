import awsLambdaFastify from '@fastify/aws-lambda';
import { buildApp } from './app.js';
import { liveService, consume } from './runtime.js';
import { authenticateRequest } from './access.js';

// The adapter must decorate the app before ready(). No sockets or cloud clients.
const app = buildApp({
  logger: true,
  mode: process.env.DEPLOYMENT_ENV === 'aws' ? 'aws' : 'local',
  authenticate: authenticateRequest,
  service: liveService,
});
const proxy = awsLambdaFastify(app);
const ready = app.ready();
export const handler = async (
  event:
    Parameters<typeof proxy>[0] | { Records: Parameters<typeof consume>[0] },
  context: Parameters<typeof proxy>[1],
) => {
  if (
    event &&
    typeof event === 'object' &&
    'Records' in event &&
    !('requestContext' in event) &&
    !('httpMethod' in event) &&
    !('rawPath' in event)
  )
    return consume(event.Records as Parameters<typeof consume>[0]);
  await ready;
  return proxy(event as Parameters<typeof proxy>[0], context);
};
