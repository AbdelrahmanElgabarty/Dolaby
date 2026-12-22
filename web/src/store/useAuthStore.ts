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

export const useAuthStore = create<AuthState>((set, get) => ({
  status: 'booting',
  user: null,
  account: null,
  accessToken: null,

  clearSession: () => {
    set({ status: 'anonymous', user: null, account: null, accessToken: null });
  },

  bootstrap: async () => {
    set({ status: 'booting' });
    const refreshed = await api.silentRefresh();
    if (!refreshed) {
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
    const requestLogout = api.auth.logout().catch(() => undefined);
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

export const api: ApiClient = (() => {
  if (!apiInstance) {
    apiInstance = createApiClient({
      getAccessToken: () => useAuthStore.getState().accessToken,
      onTokenRefreshed: (auth: AuthResponse) => {
        useAuthStore.setState({
          status: 'authenticated',
          user: auth.user,
          accessToken: auth.token,
        });
      },
      onSessionExpired: () => {
        useAuthStore.getState().clearSession();
      },
    });
  }
  return apiInstance;
})();
