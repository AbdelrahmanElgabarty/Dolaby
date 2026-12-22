import { create } from 'zustand';
import { createApiClient, type ApiClient } from '../lib/api';
import { clearWardrobeSnapshot } from '../lib/offlineCache';
import type { Account, AuthResponse, PublicUser } from '../lib/types';

export type AuthStatus = 'booting' | 'authenticated' | 'anonymous';

interface AuthState {
  status: AuthStatus;
  user: PublicUser | null;
  account: Account | null;
  /** Short-lived JWT stored strictly in memory — NEVER in localStorage or sessionStorage. */
  accessToken: string | null;
  bootstrap: () => Promise<boolean>;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, name?: string) => Promise<void>;
  logout: () => Promise<void>;
  loadAccount: () => Promise<void>;
  updateAccount: (body: {
    currentPassword: string;
    email?: string;
    newPassword?: string;
    name?: string;
    avatarUrl?: string | null;
  }) => Promise<Account>;
  clearSession: () => void;
}

let apiInstance: ApiClient | null = null;
let launchRefresh: Promise<unknown> | null = null;

// Public profile only (never tokens): lets a returning user see the closet before the server answers.
const CACHED_USER_KEY = 'dolaby.user';

function readCachedUser(): PublicUser | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(CACHED_USER_KEY) ?? 'null') as PublicUser | null;
    return parsed && typeof parsed.id === 'number' ? parsed : null;
  } catch {
    return null;
  }
}

function writeCachedUser(user: PublicUser | null): void {
  try {
    if (user) {
      const { id, name, email } = user;
      localStorage.setItem(CACHED_USER_KEY, JSON.stringify({ id, name, email }));
    } else {
      localStorage.removeItem(CACHED_USER_KEY);
    }
  } catch {
    // Storage restricted
  }
}

export const useAuthStore = create<AuthState>((set, get) => ({
  status: 'booting',
  user: null,
  account: null,
  accessToken: null,

  clearSession: () => {
    set({ status: 'anonymous', user: null, account: null, accessToken: null });
  },

  bootstrap: async () => {
    const cached = readCachedUser();
    if (cached) {
      set({ status: 'authenticated', user: cached });
    } else {
      set({ status: 'booting' });
    }
    const pending = api.silentRefresh();
    launchRefresh = pending;
    const refreshed = await pending;
    launchRefresh = null;
    // Signed out while the server was still answering.
    if (cached && get().status === 'anonymous') return false;
    if (!refreshed) {
      // Offline or server hiccup: keep the cached session. A real rejection already cleared it.
      if (cached && get().status === 'authenticated') return true;
      set({ status: 'anonymous', user: null, account: null, accessToken: null });
      return false;
    }
    set({
      status: 'authenticated',
      user: refreshed.user,
      accessToken: refreshed.token,
    });
    void get().loadAccount();
    return true;
  },

  login: async (email, password) => {
    const auth = await api.auth.login(email, password);
    set({
      status: 'authenticated',
      user: auth.user,
      accessToken: auth.token,
    });
    void get().loadAccount();
  },

  register: async (email, password, name) => {
    await api.auth.register(email, password, name);
    const auth = await api.auth.login(email, password);
    set({
      status: 'authenticated',
      user: auth.user,
      accessToken: auth.token,
    });
    void get().loadAccount();
  },

  logout: async () => {
    // Flip UI straight to login screen without waiting on network or IndexedDB.
    // Wait for a pending launch refresh so it cannot set a new cookie after sign-out.
    const pending = launchRefresh;
    const requestLogout = (async () => {
      await pending;
      await api.auth.logout();
    })().catch(() => undefined);
    writeCachedUser(null);
    set({ status: 'anonymous', user: null, account: null, accessToken: null });
    void clearWardrobeSnapshot().catch(() => undefined);
    await requestLogout;
  },

  loadAccount: async () => {
    try {
      const account = await api.auth.me();
      set({
        account,
        user: { id: account.id, name: account.name, email: account.email },
      });
    } catch {
      // Non-fatal; keep public user from login/refresh response
    }
  },

  updateAccount: async (body) => {
    const account = await api.auth.updateMe(body);
    set({
      account,
      user: { id: account.id, name: account.name, email: account.email },
    });
    return account;
  },
}));

// Single place that mirrors the signed-in user to storage.
useAuthStore.subscribe((state, prev) => {
  if (state.user && state.user !== prev.user) writeCachedUser(state.user);
});

export const api: ApiClient = (() => {
  if (!apiInstance) {
    apiInstance = createApiClient({
      getAccessToken: () => useAuthStore.getState().accessToken,
      onTokenRefreshed: (auth: AuthResponse) => {
        if (useAuthStore.getState().status === 'anonymous') return;
        useAuthStore.setState({
          status: 'authenticated',
          user: auth.user,
          accessToken: auth.token,
        });
      },
      onSessionExpired: () => {
        useAuthStore.getState().clearSession();
      },
      onRefreshRejected: (status) => {
        if (status === 401 || status === 403) writeCachedUser(null);
        useAuthStore.getState().clearSession();
      },
    });
  }
  return apiInstance;
})();
