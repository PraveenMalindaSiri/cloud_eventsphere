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
    repository = createRepository(documentClient(config));
    // Only validated local endpoint identity, never environment/error dumps.
    console.info(
      JSON.stringify({
        event: 'catalogue.database.configured',
        location: config.location,
        endpointHost: new URL(config.endpoint).hostname,
        endpointPort: 4566,
      }),
    );
  }
  return repository;
}
