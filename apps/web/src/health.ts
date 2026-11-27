import { config, type ServiceId } from './config';

export type HealthResult = {
  state: 'available' | 'unavailable' | 'error';
  detail: string;
};

export async function fetchHealth(
  service: ServiceId,
  signal: AbortSignal,
): Promise<HealthResult> {
  try {
    const response = await fetch(
      `${config.apiBaseUrl}/api/v1/${service}/health`,
      {
        signal: AbortSignal.any([
          signal,
          AbortSignal.timeout(config.healthTimeoutMs),
        ]),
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
      body.version !== config.scaffoldVersion
    )
      return { state: 'error', detail: 'Unexpected health response' };
    return {
      state: 'available',
      detail: `Liveness confirmed · v${body.version}`,
    };
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      return { state: 'unavailable', detail: 'Timed out after 4 seconds' };
    }
    return { state: 'unavailable', detail: 'Could not reach the service' };
  }
}
