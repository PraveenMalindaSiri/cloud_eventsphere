import { createCapacityManagement } from './capacity-management.js';
import { createOwnerProof } from './private-client.js';
import { createReservationService, type ReservationService } from './domain.js';
import { databaseConfig, documentClient, createStore } from './store.js';
import { catalogueBase, createCatalogue } from './catalogue.js';
import { createHistoryService, type HistoryService } from './history.js';
let history: HistoryService | undefined;
export function liveHistory() {
  if (!history) {
    const config = databaseConfig(process.env);
    history = createHistoryService(
      documentClient(config),
      config.reservationTable,
    );
  }
  return history;
}
let service: ReservationService | undefined;
export function liveService() {
  if (!service) {
    const config = databaseConfig(process.env),
      base = catalogueBase(process.env);
    service = createReservationService({
      store: createStore(documentClient(config), config),
      catalogue: createCatalogue(base, config.mode, config.region),
    });
    console.info(
      JSON.stringify({
        event: 'reservation.dependencies.configured',
        location: config.location,
        mode: config.mode,
        databaseHost: config.endpoint
          ? new URL(config.endpoint).hostname
          : 'aws-regional',
        catalogueHost: new URL(base).hostname,
        port: config.mode === 'local' ? 4566 : 443,
      }),
    );
  }
  return service;
}

let management: ReturnType<typeof createCapacityManagement> | undefined;
export function liveCapacityManagement() {
  if (!management) {
    const c = databaseConfig(process.env);
    management = createCapacityManagement({
      store: createStore(documentClient(c), c),
      catalogue: createOwnerProof(process.env),
    });
  }
  return management;
}
