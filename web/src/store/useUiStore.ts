import { create } from 'zustand';
import type { AppTab, Language, ThemeMode } from '../lib/types';
import { applyLangToDom, readStoredLang, translate, type TranslationKey } from '../lib/i18n';
import { applyThemeToDom, readStoredTheme, resolveTheme } from '../lib/theme';

interface UiState {
  activeTab: AppTab;
  snapOpen: boolean;
  selectedItemId: number | null;
  profileOpen: boolean;
  lang: Language;
  theme: ThemeMode;
  resolvedTheme: 'light' | 'dark';
  isOnline: boolean;
  isSyncing: boolean;
  lastSyncedAt: string | null;
  setActiveTab: (tab: AppTab) => void;
  setSnapOpen: (open: boolean) => void;
  openItem: (id: number | null) => void;
  setProfileOpen: (open: boolean) => void;
  setLang: (lang: Language) => void;
  toggleLang: () => void;
  setTheme: (mode: ThemeMode) => void;
  setOnline: (online: boolean) => void;
  setSyncing: (syncing: boolean) => void;
  setLastSyncedAt: (iso: string | null) => void;
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
}

const TAB_STORAGE_KEY = 'dolaby:activeTab';

function readStoredTab(): AppTab {
  if (typeof window === 'undefined') return 'home';
  try {
    const raw = window.sessionStorage.getItem(TAB_STORAGE_KEY);
    if (raw === 'home' || raw === 'studio' || raw === 'closet' || raw === 'insights') return raw;
  } catch {
    // Ignore storage access errors in private browsing.
  }
  return 'home';
}

const initialTab = readStoredTab();
const initialLang = typeof window !== 'undefined' ? readStoredLang() : 'en';
const initialTheme = typeof window !== 'undefined' ? readStoredTheme() : 'system';
const initialResolved = typeof window !== 'undefined' ? resolveTheme(initialTheme) : 'light';

export const useUiStore = create<UiState>((set, get) => ({
  activeTab: initialTab,
  snapOpen: false,
  selectedItemId: null,
  profileOpen: false,
  lang: initialLang,
  theme: initialTheme,
  resolvedTheme: initialResolved,
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  isSyncing: false,
  lastSyncedAt: null,

  setActiveTab: (activeTab) => {
    try {
      window.sessionStorage.setItem(TAB_STORAGE_KEY, activeTab);
    } catch {
      // Ignore storage access errors.
    }
    set((state) => ({
      activeTab,
      selectedItemId: state.activeTab !== activeTab ? null : state.selectedItemId,
    }));
  },
  setSnapOpen: (snapOpen) => set({ snapOpen }),
  openItem: (selectedItemId) => set({ selectedItemId }),
  setProfileOpen: (profileOpen) => set({ profileOpen }),

  setLang: (lang) => {
    applyLangToDom(lang);
    set({ lang });
  },

  toggleLang: () => {
    const order: Language[] = ['en', 'ar', 'ar-EG'];
    const current = get().lang;
    const next = order[(order.indexOf(current) + 1) % order.length];
    applyLangToDom(next);
    set({ lang: next });
  },

  setTheme: (theme) => {
    const resolvedTheme = applyThemeToDom(theme);
    set({ theme, resolvedTheme });
  },

  setOnline: (isOnline) => set({ isOnline }),
  setSyncing: (isSyncing) => set({ isSyncing }),
  setLastSyncedAt: (lastSyncedAt) => set({ lastSyncedAt }),

  t: (key, params) => translate(get().lang, key, params),
}));
