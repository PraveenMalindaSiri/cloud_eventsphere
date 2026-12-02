import {
  createRepository,
  databaseConfig,
  documentClient,
} from './repository.js';
import type { EventRepository } from './events.js';

let repository: EventRepository | undefined;
export function liveRepository() {
  if (!repository) {
    const config = databaseConfig(process.env);
    repository = createRepository(documentClient(config), 3000, config.table);
    // Only validated mode/endpoint identity, never environment/error dumps.
    console.info(
      JSON.stringify({
        event: 'catalogue.database.configured',
        location: config.location,
        mode: config.mode,
        endpointHost: config.endpoint
          ? new URL(config.endpoint).hostname
          : 'aws-regional',
      }),
    );
  }
  return repository;
}
