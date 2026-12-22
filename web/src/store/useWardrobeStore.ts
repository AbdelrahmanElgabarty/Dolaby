import { create } from 'zustand';
import { currentSeasonKey } from '../lib/constants';
import {
  loadWardrobeSnapshot,
  saveWardrobeSnapshot,
} from '../lib/offlineCache';
import type {
  CreateItemPayload,
  GapAnalysisReport,
  Item,
  Occasion,
  OutfitWithItems,
  RankedOutfit,
  Season,
  UpdateItemPayload,
  WearLog,
  WearStats,
} from '../lib/types';
import { api, useAuthStore } from './useAuthStore';
import { useUiStore } from './useUiStore';

interface WardrobeState {
  items: Item[];
  archivedItems: Item[];
  outfits: OutfitWithItems[];
  wearLogs: WearLog[];
  wearStats: WearStats | null;
  gaps: GapAnalysisReport | null;
  suggestions: RankedOutfit[];
  suggestionOccasion: Occasion;
  suggestionSeason: Season;
  loading: boolean;
  suggestionsLoading: boolean;
  initialized: boolean;
  loadOfflineCache: () => Promise<boolean>;
  syncAll: (options?: { silent?: boolean }) => Promise<void>;
  refreshGapsAndWear: () => Promise<void>;
  fetchSuggestions: (occasion?: Occasion, season?: Season) => Promise<void>;
  upsertItem: (item: Item) => void;
  createItem: (payload: CreateItemPayload) => Promise<Item>;
  updateItem: (id: number, patch: UpdateItemPayload) => Promise<Item>;
  setItemStatus: (id: number, status: 'clean' | 'dirty') => Promise<Item>;
  deleteItem: (id: number) => Promise<void>;
  uploadItemPhoto: (id: number, blob: Blob, filename: string, source?: Blob) => Promise<Item>;
  pollItemPhoto: (
    id: number,
    onUpdate?: (item: Item) => void,
    options?: { intervalMs?: number; maxAttempts?: number; shouldStop?: () => boolean }
  ) => Promise<Item | null>;
  saveOutfit: (payload: {
    name: string;
    itemIds: number[];
    occasion?: Occasion;
    season?: Season;
  }) => Promise<OutfitWithItems>;
  logWear: (payload: { itemIds?: number[]; outfitId?: number; wornOn?: string }) => Promise<WearLog>;
  reset: () => void;
}

function partitionItems(all: Item[]): { active: Item[]; archived: Item[] } {
  const active: Item[] = [];
  const archived: Item[] = [];
  for (const item of all) {
    if (item.isArchived) archived.push(item);
    else active.push(item);
  }
  return { active, archived };
}

function persistSnapshot(state: WardrobeState): void {
  const userId = useAuthStore.getState().user?.id;
  if (!userId) return;
  void saveWardrobeSnapshot({
    userId,
    items: state.items,
    archivedItems: state.archivedItems,
    outfits: state.outfits,
    wearLogs: state.wearLogs,
    wearStats: state.wearStats,
    gaps: state.gaps,
    savedAt: new Date().toISOString(),
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export const useWardrobeStore = create<WardrobeState>((set, get) => ({
  items: [],
  archivedItems: [],
  outfits: [],
  wearLogs: [],
  wearStats: null,
  gaps: null,
  suggestions: [],
  suggestionOccasion: 'casual',
  suggestionSeason: currentSeasonKey(),
  loading: false,
  suggestionsLoading: false,
  initialized: false,

  loadOfflineCache: async () => {
    const userId = useAuthStore.getState().user?.id;
    const snap = await loadWardrobeSnapshot(userId);
    if (!snap) return false;
    set({
      items: snap.items,
      archivedItems: snap.archivedItems,
      outfits: snap.outfits,
      wearLogs: snap.wearLogs,
      wearStats: snap.wearStats,
      gaps: snap.gaps,
      initialized: true,
    });
    useUiStore.getState().setLastSyncedAt(snap.savedAt);
    return true;
  },

  syncAll: async ({ silent = false } = {}) => {
    const ui = useUiStore.getState();
    if (!silent) set({ loading: true });
    ui.setSyncing(true);

    try {
      const { suggestionOccasion, suggestionSeason } = get();
      const [allItems, outfits, wearLogs, wearStats, gaps, suggestions] =
        await Promise.all([
          api.items.list({ includeArchived: true }),
          api.outfits.list(),
          api.wearlog.list(),
          api.wearlog.stats(),
          api.analytics.gaps(),
          api.outfits
            .suggestions({
              occasion: suggestionOccasion,
              season: suggestionSeason,
              limit: 6,
            })
            .catch(() => []),
        ]);

      const { active, archived } = partitionItems(allItems);
      const nowIso = new Date().toISOString();
      set({
        items: active,
        archivedItems: archived,
        outfits,
        wearLogs,
        wearStats,
        gaps,
        suggestions,
        loading: false,
        initialized: true,
      });
      ui.setLastSyncedAt(nowIso);
      persistSnapshot(get());
    } catch (err) {
      // Fall back to offline cache if available and not yet initialized
      if (!get().initialized) {
        await get().loadOfflineCache();
      }
      set({ loading: false, initialized: true });
      throw err;
    } finally {
      ui.setSyncing(false);
    }
  },

  refreshGapsAndWear: async () => {
    try {
      const [wearLogs, wearStats, gaps] = await Promise.all([
        api.wearlog.list(),
        api.wearlog.stats(),
        api.analytics.gaps(),
      ]);
      set({ wearLogs, wearStats, gaps });
      persistSnapshot(get());
    } catch {
      // Keep stale read state when offline
    }
  },

  fetchSuggestions: async (occasion, season) => {
    const nextOcc = occasion ?? get().suggestionOccasion;
    const nextSeason = season ?? get().suggestionSeason;
    set({
      suggestionOccasion: nextOcc,
      suggestionSeason: nextSeason,
      suggestionsLoading: true,
    });
    try {
      const suggestions = await api.outfits.suggestions({
        occasion: nextOcc,
        season: nextSeason,
        limit: 6,
      });
      set({ suggestions, suggestionsLoading: false });
    } catch {
      set({ suggestionsLoading: false });
    }
  },

  upsertItem: (item) => {
    set((state) => {
      const without = [...state.items, ...state.archivedItems].filter((i) => i.id !== item.id);
      const nextAll = [item, ...without].sort((a, b) => b.id - a.id);
      const { active, archived } = partitionItems(nextAll);
      return { items: active, archivedItems: archived };
    });
    persistSnapshot(get());
  },

  createItem: async (payload) => {
    const created = await api.items.create(payload);
    get().upsertItem(created);
    return created;
  },

  updateItem: async (id, patch) => {
    const updated = await api.items.update(id, patch);
    get().upsertItem(updated);
    void get().refreshGapsAndWear();
    void get().fetchSuggestions();
    return updated;
  },

  setItemStatus: async (id, status) => {
    const updated = await api.items.setStatus(id, status);
    get().upsertItem(updated);
    void get().fetchSuggestions();
    return updated;
  },

  deleteItem: async (id) => {
    await api.items.remove(id);
    set((state) => ({
      items: state.items.filter((i) => i.id !== id),
      archivedItems: state.archivedItems.filter((i) => i.id !== id),
      outfits: state.outfits.map((o) => ({
        ...o,
        itemIds: o.itemIds.filter((itemId) => itemId !== id),
        items: o.items.filter((i) => i.id !== id),
      })),
    }));
    persistSnapshot(get());
    void get().refreshGapsAndWear();
    void get().fetchSuggestions();
  },

  uploadItemPhoto: async (id, blob, filename, source) => {
    const res = await api.items.uploadPhoto(id, blob, filename, source);
    const { jobId: _jobId, ...item } = res;
    get().upsertItem(item);
    return item;
  },

  pollItemPhoto: async (id, onUpdate, options = {}) => {
    const intervalMs = options.intervalMs ?? 800;
    const maxAttempts = options.maxAttempts ?? 28;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      if (options.shouldStop?.()) return null;
      await sleep(intervalMs);
      if (options.shouldStop?.()) return null;

      try {
        const latest = await api.items.get(id);
        get().upsertItem(latest);
        onUpdate?.(latest);
        if (latest.photoStatus !== 'processing') {
          return latest;
        }
      } catch {
        // Keep polling gently on transient hiccup
      }
    }
    return null;
  },

  saveOutfit: async (payload) => {
    const created = await api.outfits.create(payload);
    set((state) => ({ outfits: [created, ...state.outfits] }));
    persistSnapshot(get());
    return created;
  },

  logWear: async (payload) => {
    const log = await api.wearlog.create(payload);
    set((state) => ({ wearLogs: [log, ...state.wearLogs] }));
    persistSnapshot(get());
    void get().refreshGapsAndWear();
    return log;
  },

  reset: () => {
    set({
      items: [],
      archivedItems: [],
      outfits: [],
      wearLogs: [],
      wearStats: null,
      gaps: null,
      suggestions: [],
      loading: false,
      suggestionsLoading: false,
      initialized: false,
    });
  },
}));
