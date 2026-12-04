import { buildApp } from './app.js';
import { liveCapacityManagement, liveService, liveHistory } from './runtime.js';
import { authenticateRequest } from './access.js';

const host = process.env.HOST ?? '127.0.0.1';
const port = Number(process.env.PORT ?? 3002);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer from 1 to 65535');
}
const app = buildApp({
  logger: true,
  service: liveService,
  management: liveCapacityManagement,
  history: liveHistory,
  mode: process.env.DEPLOYMENT_ENV === 'aws' ? 'aws' : 'local',
  authenticate: authenticateRequest,
});
let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  try {
    await app.close();
  } catch {
    process.exitCode = 1;
  }
}
process.once('SIGINT', () => void stop());
process.once('SIGTERM', () => void stop());
async function start() {
  try {
    await app.listen({ host, port });
  } catch {
    app.log.error(
      'Unable to start reservation; check HOST, PORT and port availability',
    );
    await app.close();
    process.exitCode = 1;
  }
}
void start();
