export const config = {
  apiBaseUrl: (import.meta.env?.VITE_API_BASE_URL ?? '').replace(/\/$/, ''),
  catalogueOnlyHealth: import.meta.env?.VITE_CATALOGUE_ONLY_HEALTH === 'true',
  reservationHealth: import.meta.env?.VITE_RESERVATION_HEALTH === 'true',
  healthServices: import.meta.env?.VITE_HEALTH_SERVICES as string | undefined,
  healthTimeoutMs: 4000,
  scaffoldVersion: '0.1.0',
};

export const services = [
  {
    id: 'catalogue',
    name: 'Catalogue',
    purpose: 'Event details, organisers and publication.',
    port: 3001,
  },
  {
    id: 'reservation',
    name: 'Reservation',
    purpose: 'Capacity accounting and reservations.',
    port: 3002,
  },
  {
    id: 'ticketing',
    name: 'Ticketing',
    purpose: 'Issued tickets and entry validation.',
    port: 3003,
  },
] as const;

export type ServiceId = (typeof services)[number]['id'];
