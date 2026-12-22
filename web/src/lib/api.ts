import type {
  Account,
  AuthResponse,
  CreateItemPayload,
  GapAnalysisReport,
  Item,
  Occasion,
  OutfitWithItems,
  PublicUser,
  RankedOutfit,
  Season,
  UpdateItemPayload,
  UploadPhotoResponse,
  WearLog,
  WearStats,
} from './types';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly payload?: unknown
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface ApiClientHooks {
  getAccessToken: () => string | null;
  onTokenRefreshed: (auth: AuthResponse) => void;
  onSessionExpired: () => void;
  /** The server answered the refresh with an error (never called when offline). */
  onRefreshRejected?: (status: number) => void;
  baseUrl?: string;
  fetchFn?: typeof fetch;
}

function normalizeBaseUrl(raw?: string): string {
  if (!raw) return '';
  return raw.trim().replace(/\/+$/, '');
}

function defaultApiBaseUrl(): string {
  const env = import.meta.env as Record<string, string | undefined>;
  return normalizeBaseUrl(env.VITE_API_URL);
}

const NO_RETRY_PATHS = new Set([
  '/auth/login',
  '/auth/register',
  '/auth/refresh',
  '/auth/logout',
]);

async function extractErrorMessage(res: Response): Promise<{ message: string; payload: unknown }> {
  const text = await res.text();
  if (!text) return { message: `Request failed (${res.status})`, payload: null };
  try {
    const parsed = JSON.parse(text) as { error?: { message?: string }; message?: string };
    const message = parsed.error?.message ?? parsed.message ?? `Request failed (${res.status})`;
    return { message, payload: parsed };
  } catch {
    return { message: text.slice(0, 160), payload: text };
  }
}

export interface ApiClient {
  request<T>(path: string, init?: RequestInit, allowRefreshRetry?: boolean): Promise<T>;
  silentRefresh(): Promise<AuthResponse | null>;
  auth: {
    register(email: string, password: string, name?: string): Promise<PublicUser>;
    login(email: string, password: string): Promise<AuthResponse>;
    refresh(): Promise<AuthResponse>;
    logout(): Promise<{ ok: boolean }>;
    me(): Promise<Account>;
    updateMe(body: {
      currentPassword: string;
      email?: string;
      newPassword?: string;
      name?: string;
      avatarUrl?: string | null;
    }): Promise<Account>;
  };
  items: {
    list(params?: {
      category?: string;
      color?: string;
      season?: string;
      fabric?: string;
      includeArchived?: boolean;
    }): Promise<Item[]>;
    get(id: number): Promise<Item>;
    create(payload: CreateItemPayload): Promise<Item>;
    update(id: number, patch: UpdateItemPayload): Promise<Item>;
    setStatus(id: number, status: 'clean' | 'dirty'): Promise<Item>;
    remove(id: number): Promise<{ id: number }>;
    uploadPhoto(id: number, blob: Blob, filename: string, source?: Blob): Promise<UploadPhotoResponse>;
  };
  outfits: {
    list(): Promise<OutfitWithItems[]>;
    create(payload: {
      name: string;
      itemIds: number[];
      occasion?: Occasion;
      season?: Season;
    }): Promise<OutfitWithItems>;
    suggestions(params: {
      occasion: Occasion;
      season: Season;
      limit?: number;
    }): Promise<RankedOutfit[]>;
  };
  wearlog: {
    list(): Promise<WearLog[]>;
    stats(): Promise<WearStats>;
    create(payload: { itemIds?: number[]; outfitId?: number; wornOn?: string }): Promise<WearLog>;
  };
  analytics: {
    gaps(): Promise<GapAnalysisReport>;
  };
}

export function createApiClient(hooks: ApiClientHooks): ApiClient {
  const baseUrl = hooks.baseUrl !== undefined ? normalizeBaseUrl(hooks.baseUrl) : defaultApiBaseUrl();
  const resolveUrl = (path: string) => (baseUrl ? `${baseUrl}${path}` : path);
  const fetchImpl = hooks.fetchFn ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
  let refreshInFlight: Promise<AuthResponse | null> | null = null;

  async function silentRefresh(): Promise<AuthResponse | null> {
    if (refreshInFlight) return refreshInFlight;

    refreshInFlight = (async () => {
      try {
        const res = await fetchImpl(resolveUrl('/auth/refresh'), {
          method: 'POST',
          credentials: 'include',
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) {
          hooks.onRefreshRejected?.(res.status);
          return null;
        }
        const data = (await res.json()) as AuthResponse;
        if (!data?.token || !data?.user) {
          return null;
        }
        hooks.onTokenRefreshed(data);
        return data;
      } catch {
        return null;
      } finally {
        refreshInFlight = null;
      }
    })();

    return refreshInFlight;
  }

  async function request<T>(
    path: string,
    init: RequestInit = {},
    allowRefreshRetry = true
  ): Promise<T> {
    const headers = new Headers(init.headers);
    const token = hooks.getAccessToken();
    if (token && !NO_RETRY_PATHS.has(path)) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    if (!headers.has('Accept')) {
      headers.set('Accept', 'application/json');
    }

    const res = await fetchImpl(resolveUrl(path), {
      ...init,
      headers,
      credentials: 'include',
    });

    if (res.status === 401 && allowRefreshRetry && !NO_RETRY_PATHS.has(path)) {
      const refreshed = await silentRefresh();
      if (refreshed) {
        return request<T>(path, init, false);
      }
      hooks.onSessionExpired();
    }

    if (!res.ok) {
      const { message, payload } = await extractErrorMessage(res);
      throw new ApiError(res.status, message, payload);
    }

    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  return {
    request,
    silentRefresh,
    auth: {
      register: (email, password, name) =>
        request<PublicUser>(
          '/auth/register',
          { method: 'POST', body: JSON.stringify({ email, password, name }) },
          false
        ),
      login: (email, password) =>
        request<AuthResponse>(
          '/auth/login',
          { method: 'POST', body: JSON.stringify({ email, password }) },
          false
        ),
      refresh: () =>
        request<AuthResponse>('/auth/refresh', { method: 'POST' }, false),
      logout: () =>
        request<{ ok: boolean }>('/auth/logout', { method: 'POST' }, false),
      me: () => request<Account>('/auth/me'),
      updateMe: (body) =>
        request<Account>('/auth/me', { method: 'PATCH', body: JSON.stringify(body) }),
    },
    items: {
      list(params = {}) {
        const qs = new URLSearchParams();
        if (params.category) qs.set('category', params.category);
        if (params.color) qs.set('color', params.color);
        if (params.season) qs.set('season', params.season);
        if (params.fabric) qs.set('fabric', params.fabric);
        if (params.includeArchived) qs.set('includeArchived', 'true');
        const suffix = qs.toString() ? `?${qs.toString()}` : '';
        return request<Item[]>(`/items${suffix}`);
      },
      get: (id) => request<Item>(`/items/${id}`),
      create: (payload) =>
        request<Item>('/items', { method: 'POST', body: JSON.stringify(payload) }),
      update: (id, patch) =>
        request<Item>(`/items/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
      setStatus: (id, status) =>
        request<Item>(`/items/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }),
      remove: (id) => request<{ id: number }>(`/items/${id}`, { method: 'DELETE' }),
      uploadPhoto(id, blob, filename, source) {
        const form = new FormData();
        form.append('photo', blob, filename);
        if (source && blob.size + source.size < 4_000_000) form.append('source', source, 'source.jpg');
        return request<UploadPhotoResponse>(`/items/${id}/photo`, {
          method: 'POST',
          body: form,
        });
      },
    },
    outfits: {
      list: () => request<OutfitWithItems[]>('/outfits'),
      create: (payload) =>
        request<OutfitWithItems>('/outfits', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),
      suggestions({ occasion, season, limit = 6 }) {
        const qs = new URLSearchParams({
          occasion,
          season,
          limit: String(limit),
        });
        return request<RankedOutfit[]>(`/outfits/suggestions?${qs.toString()}`);
      },
    },
    wearlog: {
      list: () => request<WearLog[]>('/wearlog'),
      stats: () => request<WearStats>('/wearlog/stats'),
      create: (payload) =>
        request<WearLog>('/wearlog', { method: 'POST', body: JSON.stringify(payload) }),
    },
    analytics: {
      gaps: () => request<GapAnalysisReport>('/analytics/gaps'),
    },
  };
}
