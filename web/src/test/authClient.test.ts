import { describe, expect, it, vi, beforeEach } from 'vitest';
import { createApiClient, ApiError } from '../lib/api';
import type { AuthResponse } from '../lib/types';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('silent auth refresh API client', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('sends credentials: include, attaches in-memory Bearer token, and never writes tokens to storage', async () => {
    let token: string | null = 'initial-access-token';
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse([{ id: 1, name: 'White Tee' }])
    );

    const client = createApiClient({
      getAccessToken: () => token,
      onTokenRefreshed: (auth) => {
        token = auth.token;
      },
      onSessionExpired: vi.fn(),
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    await client.items.list();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0];
    expect(init?.credentials).toBe('include');
    const headers = init?.headers as Headers;
    expect(headers.get('Authorization')).toBe('Bearer initial-access-token');
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('deduplicates concurrent 401 refreshes into one POST /auth/refresh and transparently retries each call once', async () => {
    let token: string | null = 'expired-token';
    const refreshedAuth: AuthResponse = {
      token: 'fresh-token',
      user: { id: 7, name: 'Ali', email: 'ali@example.com' },
    };
    let refreshCalls = 0;

    const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const path = String(url);
      if (path === '/auth/refresh') {
        refreshCalls += 1;
        await new Promise((r) => setTimeout(r, 15));
        return jsonResponse(refreshedAuth, 200);
      }
      const authHeader = (init?.headers as Headers).get('Authorization');
      if (authHeader !== 'Bearer fresh-token') {
        return jsonResponse({ error: { message: 'Token expired' } }, 401);
      }
      if (path === '/items') return jsonResponse([{ id: 10 }]);
      if (path === '/outfits') return jsonResponse([{ id: 20 }]);
      return jsonResponse({}, 404);
    });

    const onSessionExpired = vi.fn();
    const client = createApiClient({
      getAccessToken: () => token,
      onTokenRefreshed: (auth) => {
        token = auth.token;
      },
      onSessionExpired,
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    const [items, outfits] = await Promise.all([client.items.list(), client.outfits.list()]);
    expect(items).toEqual([{ id: 10 }]);
    expect(outfits).toEqual([{ id: 20 }]);
    expect(refreshCalls).toBe(1);
    expect(token).toBe('fresh-token');
    expect(onSessionExpired).not.toHaveBeenCalled();
  });

  it('triggers onSessionExpired and throws ApiError(401) when refresh cookie is invalid', async () => {
    let token: string | null = 'expired';
    const onSessionExpired = vi.fn();
    const fetchMock = vi.fn(async (url: RequestInfo | URL) => {
      if (String(url) === '/auth/refresh') {
        return jsonResponse({ error: { message: 'Invalid refresh token' } }, 401);
      }
      return jsonResponse({ error: { message: 'Unauthorized' } }, 401);
    });

    const client = createApiClient({
      getAccessToken: () => token,
      onTokenRefreshed: (auth) => {
        token = auth.token;
      },
      onSessionExpired,
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    await expect(client.items.list()).rejects.toBeInstanceOf(ApiError);
    expect(onSessionExpired).toHaveBeenCalledTimes(1);
  });

  it('does not loop or clear session on 403 wrong password during account update', async () => {
    const onSessionExpired = vi.fn();
    const fetchMock = vi.fn(async () =>
      jsonResponse({ error: { message: 'Current password is wrong' } }, 403)
    );

    const client = createApiClient({
      getAccessToken: () => 'valid-token',
      onTokenRefreshed: vi.fn(),
      onSessionExpired,
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    await expect(
      client.auth.updateMe({ currentPassword: 'wrong', name: 'New' })
    ).rejects.toMatchObject({ status: 403 });
    expect(onSessionExpired).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('prefixes requests with normalized baseUrl when configured for cross-origin deploys', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ status: 'ok' }));
    const client = createApiClient({
      baseUrl: 'https://dolaby-api.onrender.com/',
      getAccessToken: () => 'tok',
      onTokenRefreshed: vi.fn(),
      onSessionExpired: vi.fn(),
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    await client.items.list();
    expect(fetchMock).toHaveBeenCalledWith(
      'https://dolaby-api.onrender.com/items',
      expect.objectContaining({ credentials: 'include' })
    );
  });
});
