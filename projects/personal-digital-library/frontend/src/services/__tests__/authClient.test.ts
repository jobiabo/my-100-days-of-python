import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import { createAuthClient } from '../auth/authClient';

function mockFetch(impl: (url: string, init?: RequestInit) => Promise<Response>) {
  vi.stubGlobal('fetch', vi.fn(impl));
  return fetch as unknown as ReturnType<typeof vi.fn>;
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
afterEach(() => vi.unstubAllGlobals());

describe('auth client', () => {
  const client = createAuthClient('/api');

  it('reads a signed-out session', async () => {
    const f = mockFetch(async () => json({ authenticated: false, googleEnabled: true }));
    expect(await client.getSession()).toEqual({ authenticated: false, googleEnabled: true });
    expect(f.mock.calls[0]![0]).toBe('/api/v1/auth/session');
    expect(f.mock.calls[0]![1]).toMatchObject({ credentials: 'same-origin', cache: 'no-store' });
  });

  it('reads a signed-in session', async () => {
    const user = { id: 'u', fullName: 'Ada', email: 'a@b.c', avatarUrl: null, role: 'USER', status: 'ACTIVE' };
    mockFetch(async () => json({ authenticated: true, googleEnabled: true, csrfToken: 'tok', user }));
    const info = await client.getSession();
    expect(info.authenticated && info.csrfToken).toBe('tok');
  });

  it('rejects malformed answers and maps network failures to ApiError(status null)', async () => {
    mockFetch(async () => json({ nope: true }));
    await expect(client.getSession()).rejects.toBeInstanceOf(ApiError);
    mockFetch(async () => json({}, 500));
    await expect(client.getSession()).rejects.toMatchObject({ status: 500 });
    mockFetch(async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(client.getSession()).rejects.toMatchObject({ name: 'ApiError', status: null });
  });

  it('sends the CSRF token on sign-out', async () => {
    const f = mockFetch(async () => json({ authenticated: false }));
    await client.logout('csrf-123');
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe('/api/v1/auth/logout');
    expect(init).toMatchObject({ method: 'POST', credentials: 'same-origin' });
    expect((init as RequestInit).headers).toMatchObject({ 'X-CSRF-Token': 'csrf-123' });
  });

  it('builds the Google start URL with an encoded return path', () => {
    expect(client.googleStartUrl('/read/a b?page=2')).toBe('/api/v1/auth/google/start?return_to=%2Fread%2Fa%20b%3Fpage%3D2');
  });
});
