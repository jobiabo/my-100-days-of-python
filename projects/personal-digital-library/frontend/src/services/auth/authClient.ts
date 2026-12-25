import { ApiError } from '../api/client';

export interface SessionUser {
  id: string;
  fullName: string;
  email: string;
  avatarUrl: string | null;
  role: 'USER' | 'ADMIN';
  status: 'ACTIVE' | 'SUSPENDED';
}

export type SessionInfo =
  | { authenticated: false; googleEnabled: boolean }
  | { authenticated: true; googleEnabled: boolean; csrfToken: string; user: SessionUser };

export interface AuthClient {
  /** Network failures throw ApiError (status null) so callers can keep using the cached identity offline. */
  getSession(signal?: AbortSignal): Promise<SessionInfo>;
  logout(csrfToken: string | null): Promise<void>;
  /** Where the browser is sent to start Google sign-in or sign-up (a normal page navigation, not fetch). */
  googleStartUrl(returnTo: string): string;
}

function isSessionInfo(v: unknown): v is SessionInfo {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  if (typeof o.authenticated !== 'boolean' || typeof o.googleEnabled !== 'boolean') return false;
  if (!o.authenticated) return true;
  const u = o.user as Record<string, unknown> | undefined;
  return typeof o.csrfToken === 'string' && !!u && typeof u.id === 'string' && typeof u.email === 'string' && typeof u.fullName === 'string';
}

/** `apiBase` is the same-origin API prefix (default `/api`). Cookies are same-origin only. */
export function createAuthClient(apiBase: string, timeoutMs = 6000): AuthClient {
  const v1 = `${apiBase}/v1`;
  return {
    async getSession(signal) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const onAbort = () => controller.abort();
      signal?.addEventListener('abort', onAbort, { once: true });
      try {
        const response = await fetch(`${v1}/auth/session`, {
          credentials: 'same-origin',
          headers: { Accept: 'application/json' },
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!response.ok) throw new ApiError(`Server responded with ${response.status}.`, response.status);
        const body: unknown = await response.json();
        if (!isSessionInfo(body)) throw new ApiError('Unexpected response from the session endpoint.');
        return body;
      } catch (error) {
        if (error instanceof ApiError) throw error;
        if (signal?.aborted) throw error;
        throw new ApiError('Could not reach the server.', null, { cause: error });
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
      }
    },

    async logout(csrfToken) {
      const response = await fetch(`${v1}/auth/logout`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { Accept: 'application/json', ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}) },
      }).catch((cause: unknown) => {
        throw new ApiError('Could not reach the server.', null, { cause });
      });
      if (!response.ok) throw new ApiError(`Sign-out failed (${response.status}).`, response.status);
    },

    googleStartUrl(returnTo) {
      return `${v1}/auth/google/start?return_to=${encodeURIComponent(returnTo)}`;
    },
  };
}
