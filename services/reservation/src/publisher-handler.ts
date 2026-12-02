import { queueConfig, queueClient } from './queue.js';
import { documentClient } from './store.js';
import { createPublisher, publisherStore, sqsSender } from './publisher.js';
let run: ReturnType<typeof createPublisher> | undefined;
export async function handler(event: unknown) {
  if (
    !event ||
    typeof event !== 'object' ||
    Array.isArray(event) ||
    Object.keys(event).length
  )
    throw Error('Publisher accepts only an empty invocation');
  if (!run) {
    const config = queueConfig(process.env);
    run = createPublisher({
      store: publisherStore(documentClient(config), config.reservationTable),
      send: sqsSender(queueClient(config), config.queueUrl),
      log: (entry) =>
        console.info(
          JSON.stringify({ component: 'reservation-publisher', ...entry }),
        ),
    });
  }
  return run();
}
