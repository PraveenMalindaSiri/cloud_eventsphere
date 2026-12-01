import { createReservationService, type ReservationService } from './domain.js';
import { databaseConfig, documentClient, createStore } from './store.js';
import { catalogueBase, createCatalogue } from './catalogue.js';
let service: ReservationService | undefined;
export function liveService() {
  if (!service) {
    const config = databaseConfig(process.env),
      base = catalogueBase(process.env);
    service = createReservationService({
      store: createStore(documentClient(config)),
      catalogue: createCatalogue(base),
    });
    console.info(
      JSON.stringify({
        event: 'reservation.dependencies.configured',
        location: config.location,
        databaseHost: new URL(config.endpoint).hostname,
        catalogueHost: new URL(base).hostname,
        port: 4566,
      }),
    );
  }
  return service;
}
