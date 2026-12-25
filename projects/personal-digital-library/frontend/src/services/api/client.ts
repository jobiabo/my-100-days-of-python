export class ApiError extends Error {
  readonly status: number | null;
  constructor(message: string, status: number | null = null, options?: ErrorOptions) {
    super(message, options);
    this.name = 'ApiError';
    this.status = status;
  }
}

export interface HealthResponse {
  status: 'ok';
  service: string;
  version: string;
  time: string;
}

export interface ApiClient {
  checkHealth(signal?: AbortSignal): Promise<HealthResponse>;
}

const DEFAULT_TIMEOUT_MS = 5000;

function isHealthResponse(value: unknown): value is HealthResponse {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return v.status === 'ok' && typeof v.service === 'string' && typeof v.version === 'string';
}

/** Resolves the API base URL from configuration. Trailing slashes are removed. */
export function resolveApiBaseUrl(raw: string | undefined): string {
  const value = (raw ?? '/api').trim() || '/api';
  return value.replace(/\/+$/, '');
}

export function createApiClient(baseUrl: string, timeoutMs = DEFAULT_TIMEOUT_MS): ApiClient {
  async function request(path: string, signal?: AbortSignal): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new DOMException('Request timed out', 'TimeoutError')), timeoutMs);
    const onAbort = () => controller.abort(signal?.reason);
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const response = await fetch(`${baseUrl}${path}`, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });
      if (!response.ok) throw new ApiError(`Server responded with ${response.status}.`, response.status);
      return await response.json();
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (signal?.aborted) throw error; // caller cancelled: let the caller decide
      throw new ApiError('Could not reach the server.', null, { cause: error });
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }

  return {
    async checkHealth(signal) {
      const body = await request('/health', signal);
      if (!isHealthResponse(body)) throw new ApiError('Unexpected response from the health endpoint.');
      return body;
    },
  };
}
