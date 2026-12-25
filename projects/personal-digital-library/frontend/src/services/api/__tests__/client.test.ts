import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient, resolveApiBaseUrl } from '../client';

const okBody = { status: 'ok', service: 'pdl-api', version: '0.1.0', time: '2026-11-16T10:00:00+00:00' };

afterEach(() => vi.unstubAllGlobals());

describe('resolveApiBaseUrl', () => {
  it('defaults to /api and strips trailing slashes', () => {
    expect(resolveApiBaseUrl(undefined)).toBe('/api');
    expect(resolveApiBaseUrl('  ')).toBe('/api');
    expect(resolveApiBaseUrl('https://api.example.com/api//')).toBe('https://api.example.com/api');
  });
});

describe('createApiClient.checkHealth', () => {
  it('returns the parsed health payload', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(okBody), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await createApiClient('/api').checkHealth()).toEqual(okBody);
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/health');
  });

  it('throws ApiError on HTTP errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 503 })));
    await expect(createApiClient('/api').checkHealth()).rejects.toMatchObject({ name: 'ApiError', status: 503 });
  });

  it('throws ApiError when the network fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(createApiClient('/api').checkHealth()).rejects.toBeInstanceOf(ApiError);
  });

  it('rejects an unexpected payload shape', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ hello: 'world' }), { status: 200 })));
    await expect(createApiClient('/api').checkHealth()).rejects.toThrow(/Unexpected response/);
  });

  it('times out slow servers', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) => new Promise((_res, rej) => init.signal!.addEventListener('abort', () => rej(init.signal!.reason)))),
    );
    await expect(createApiClient('/api', 20).checkHealth()).rejects.toBeInstanceOf(ApiError);
  });
});
