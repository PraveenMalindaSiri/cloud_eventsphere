import { config, type ServiceId } from './config.ts';

export type HealthResult = {
  state: 'available' | 'unavailable' | 'error' | 'disabled';
  detail: string;
};

export function isHealthEnabled(service: ServiceId) {
  if (config.healthServices !== undefined) {
    const selected = config.healthServices.split(',');
    if (
      !selected.length ||
      selected.some(
        (s) => !['catalogue', 'reservation', 'ticketing'].includes(s),
      ) ||
      new Set(selected).size !== selected.length
    )
      throw Error('Invalid enabled health services');
    return selected.includes(service);
  }
  return (
    !config.catalogueOnlyHealth ||
    service === 'catalogue' ||
    (service === 'reservation' && config.reservationHealth)
  );
}

export async function fetchHealth(
  service: ServiceId,
  signal: AbortSignal,
): Promise<HealthResult> {
  if (!isHealthEnabled(service))
    return {
      state: 'disabled',
      detail: 'Not checked in this diagnostics mode.',
    };
  const timeout = AbortSignal.timeout(config.healthTimeoutMs);
  try {
    signal.throwIfAborted();
    const response = await fetch(
      `${config.apiBaseUrl}/api/v1/${service}/health`,
      {
        signal: AbortSignal.any([signal, timeout]),
        cache: 'no-store',
      },
    );
    if (!response.ok)
      return { state: 'error', detail: `HTTP ${response.status}` };
    const body: unknown = await response.json();
    if (
      typeof body !== 'object' ||
      body === null ||
      !('service' in body) ||
      body.service !== service ||
      !('status' in body) ||
      body.status !== 'ok' ||
      !('version' in body) ||
      typeof body.version !== 'string' ||
      !/^[A-Za-z0-9][A-Za-z0-9.+_-]{0,63}$/.test(body.version)
    )
      return { state: 'error', detail: 'Unexpected health response' };
    return {
      state: 'available',
      detail: `Liveness confirmed · v${body.version}`,
    };
  } catch (error) {
    if (signal.aborted) {
      return { state: 'unavailable', detail: 'Check cancelled' };
    }
    if (timeout.aborted) {
      return {
        state: 'unavailable',
        detail: `Timed out after ${config.healthTimeoutMs / 1000} seconds`,
      };
    }
    if (error instanceof SyntaxError) {
      return { state: 'error', detail: 'Invalid JSON response' };
    }
    return { state: 'unavailable', detail: 'Could not reach the service' };
  }
}
