import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Drawer } from 'vaul';
import { motion } from 'motion/react';
import {
  BookmarkPlus,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Sparkles,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { GarmentVisual } from './GarmentVisual';
import { cn } from '../lib/cn';
import { ApiError } from '../lib/api';
import { getSlotOfCategory, OCCASIONS, SEASONS, STUDIO_CANVAS_SLOTS } from '../lib/constants';
import { translateDynamic } from '../lib/i18n';
import { useUiStore } from '../store/useUiStore';
import { useWardrobeStore } from '../store/useWardrobeStore';
import type { Item, Occasion, OutfitSlot, RankedOutfit, Season } from '../lib/types';

function scorePercent(ranked: RankedOutfit): number {
  if (!ranked.breakdown.length) return Math.round(ranked.totalScore);
  const maxPossible = ranked.breakdown.length * 100;
  return Math.max(0, Math.min(100, Math.round((ranked.totalScore / maxPossible) * 100)));
}

function CollagePreview({
  lookItems,
  onTapItem,
}: {
  lookItems: Item[];
  onTapItem?: (id: number) => void;
}) {
  const count = lookItems.length;
  return (
    <div
      className={cn(
        'grid gap-2.5',
        count <= 1
          ? 'grid-cols-1'
          : count === 2
            ? 'grid-cols-2'
            : count === 3
              ? 'grid-cols-3'
              : 'grid-cols-2'
      )}
    >
      {lookItems.slice(0, 4).map((item) => (
        <button
          key={item.id}
          type="button"
          onClick={() => onTapItem?.(item.id)}
          className={cn(
            'group relative overflow-hidden rounded-[20px] transition active:scale-[0.97]',
            count === 1 ? 'aspect-[4/3]' : count === 3 ? 'aspect-[3/4]' : 'aspect-[4/3.6]'
          )}
        >
          <GarmentVisual item={item} variant="flatlay" className="h-full w-full" />
          <span className="dock-surface absolute inset-x-1.5 bottom-1.5 truncate rounded-xl px-2 py-0.5 text-[10px] font-semibold text-[var(--ink-primary)]">
            {item.name}
          </span>
        </button>
      ))}
    </div>
  );
}

export function StudioView() {
  const { lang, isOnline, openItem, setSnapOpen, t } = useUiStore();
  const {
    items,
    outfits,
    suggestions,
    suggestionOccasion,
    suggestionSeason,
    suggestionsLoading,
    fetchSuggestions,
    saveOutfit,
    logWear,
  } = useWardrobeStore();

  const [useFullPiece, setUseFullPiece] = useState(false);
  const [selectedBySlot, setSelectedBySlot] = useState<Partial<Record<OutfitSlot, number | null>>>({});
  const [wearingKey, setWearingKey] = useState<string | null>(null);
  const [loggedKey, setLoggedKey] = useState<string | null>(null);

  // Save outfit drawer state
  const [saveOpen, setSaveOpen] = useState(false);
  const [outfitName, setOutfitName] = useState('');
  const [outfitOccasion, setOutfitOccasion] = useState<Occasion>('casual');
  const [outfitSeason, setOutfitSeason] = useState<Season>(suggestionSeason);
  const [savingOutfit, setSavingOutfit] = useState(false);

  const bySlot = useMemo(() => {
    const grouped: Record<OutfitSlot, Item[]> = {
      top: [],
      bottom: [],
      full: [],
      outerwear: [],
      shoes: [],
      accessory: [],
    };
    for (const item of items) {
      grouped[getSlotOfCategory(item.category)].push(item);
    }
    return grouped;
  }, [items]);

  // Seed default canvas selection gently once items arrive
  useEffect(() => {
    if (items.length === 0) return;
    setSelectedBySlot((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const slot of ['top', 'bottom', 'shoes'] as OutfitSlot[]) {
        const list = bySlot[slot];
        const current = next[slot];
        if (current === undefined && list.length > 0) {
          next[slot] = list[0].id;
          changed = true;
        } else if (typeof current === 'number' && !list.some((i) => i.id === current)) {
          next[slot] = list[0]?.id ?? null;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [items.length, bySlot]);

  const activeCanvasSlots: readonly OutfitSlot[] = useMemo(() => {
    if (useFullPiece) return ['full', 'outerwear', 'shoes'];
    return STUDIO_CANVAS_SLOTS;
  }, [useFullPiece]);

  const canvasItems = useMemo(() => {
    const list: Item[] = [];
    for (const slot of activeCanvasSlots) {
      const id = selectedBySlot[slot];
      if (!id) continue;
      const found = items.find((i) => i.id === id);
      if (found) list.push(found);
    }
    return list;
  }, [activeCanvasSlots, selectedBySlot, items]);

  const heroLookItems = useMemo(() => {
    if (canvasItems.length > 0) return canvasItems;
    if (suggestions.length > 0) return suggestions[0].items;
    if (outfits.length > 0) return outfits[0].items;
    return items.slice(0, 3);
  }, [canvasItems, suggestions, outfits, items]);

  const cycleSlot = (slot: OutfitSlot, delta: number) => {
    const list = bySlot[slot];
    if (list.length === 0) return;
    const currentId = selectedBySlot[slot];
    const idx = list.findIndex((i) => i.id === currentId);
    const nextIdx =
      idx === -1
        ? delta > 0
          ? 0
          : list.length - 1
        : (idx + delta + list.length) % list.length;
    setSelectedBySlot((prev) => ({ ...prev, [slot]: list[nextIdx].id }));
  };

  const loadLookIntoCanvas = (lookItems: Item[]) => {
    const hasFull = lookItems.some((i) => getSlotOfCategory(i.category) === 'full');
    setUseFullPiece(hasFull);
    const next: Partial<Record<OutfitSlot, number | null>> = {
      top: null,
      bottom: null,
      full: null,
      outerwear: null,
      shoes: null,
      accessory: null,
    };
    for (const item of lookItems) {
      next[getSlotOfCategory(item.category)] = item.id;
    }
    setSelectedBySlot(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleWearItems = async (itemIds: number[], key: string) => {
    if (itemIds.length === 0) {
      toast.error(t('studio.outfitNeedItems'));
      return;
    }
    if (!isOnline) {
      toast.error(t('error.offline'));
      return;
    }
    setWearingKey(key);
    try {
      await logWear({ itemIds });
      setLoggedKey(key);
      toast.success(t('studio.loggedToday'));
      setTimeout(() => setLoggedKey((cur) => (cur === key ? null : cur)), 2400);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('error.generic'));
    } finally {
      setWearingKey(null);
    }
  };

  const handleWearSavedOutfit = async (outfitId: number) => {
    const key = `saved-${outfitId}`;
    if (!isOnline) {
      toast.error(t('error.offline'));
      return;
    }
    setWearingKey(key);
    try {
      await logWear({ outfitId });
      setLoggedKey(key);
      toast.success(t('studio.loggedToday'));
      setTimeout(() => setLoggedKey((cur) => (cur === key ? null : cur)), 2400);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('error.generic'));
    } finally {
      setWearingKey(null);
    }
  };

  const handleSaveOutfit = async (e: FormEvent) => {
    e.preventDefault();
    if (canvasItems.length === 0) {
      toast.error(t('studio.outfitNeedItems'));
      return;
    }
    setSavingOutfit(true);
    try {
      await saveOutfit({
        name: outfitName.trim(),
        itemIds: canvasItems.map((i) => i.id),
        occasion: outfitOccasion,
        season: outfitSeason,
      });
      setSaveOpen(false);
      setOutfitName('');
      toast.success(t('studio.outfitSaved'));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('error.generic'));
    } finally {
      setSavingOutfit(false);
    }
  };

  const todayLabel = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  }).format(new Date());

  if (items.length === 0) {
    return (
      <section className="safe-pb-content mx-auto max-w-lg px-4 pt-6">
        <div className="card-surface flex flex-col items-center rounded-[30px] px-6 py-12 text-center">
          <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-[var(--accent-primary)] text-[var(--accent-ink)]">
            <Camera className="h-7 w-7" />
          </div>
          <h2 className="text-[22px] font-bold tracking-tight text-[var(--ink-primary)]">
            {t('studio.emptyHeroTitle')}
          </h2>
          <p className="mt-2 max-w-xs text-[14px] leading-relaxed text-[var(--ink-secondary)]">
            {t('studio.emptyHeroDesc')}
          </p>
          <button
            type="button"
            onClick={() => setSnapOpen(true)}
            className="mt-6 inline-flex items-center gap-2 rounded-full bg-[var(--accent-primary)] px-6 py-3 text-[14px] font-semibold text-[var(--accent-ink)] transition active:scale-95"
          >
            <Camera className="h-4.5 w-4.5" />
            <span>{t('studio.emptyHeroCta')}</span>
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="safe-pb-content mx-auto max-w-lg space-y-6 px-4 pt-4">
      {/* Greeting header */}
      <div className="flex items-end justify-between gap-2">
        <div>
          <p className="text-[12px] font-medium text-[var(--ink-tertiary)]">{todayLabel}</p>
          <h2 className="text-[24px] font-bold tracking-tight text-[var(--ink-primary)]">
            {t('studio.greeting')}
          </h2>
        </div>
        <span className="tabular-nums rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-[12px] font-semibold text-[var(--ink-secondary)]">
          {items.length === 1
            ? t('common.itemCountOne')
            : t('common.itemsCount', { count: items.length })}
        </span>
      </div>

      {/* Featured "Wear Today" Look Card */}
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 320, damping: 28 }}
        className="card-surface overflow-hidden rounded-[28px] p-4"
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Sparkles className="h-4 w-4 text-[var(--accent-warm)]" />
            <span className="text-[13px] font-semibold text-[var(--ink-primary)]">
              {t('studio.featuredLook')}
            </span>
          </div>
          <span className="tabular-nums text-[12px] font-medium text-[var(--ink-tertiary)]">
            {t('studio.selectedPieces', { count: heroLookItems.length })}
          </span>
        </div>

        <CollagePreview lookItems={heroLookItems} onTapItem={(id) => openItem(id)} />

        <div className="mt-4 flex items-center gap-2">
          <button
            type="button"
            disabled={wearingKey === 'hero' || !isOnline}
            onClick={() => void handleWearItems(heroLookItems.map((i) => i.id), 'hero')}
            className={cn(
              'flex flex-1 items-center justify-center gap-2 rounded-2xl py-3 text-[14px] font-semibold transition active:scale-[0.98] disabled:opacity-60',
              loggedKey === 'hero'
                ? 'bg-[var(--accent-sage)] text-white'
                : 'bg-[var(--accent-primary)] text-[var(--accent-ink)]'
            )}
          >
            {wearingKey === 'hero' ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Check className="h-4 w-4" />
            )}
            <span>{loggedKey === 'hero' ? t('studio.loggedToday') : t('studio.wearToday')}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setOutfitOccasion(suggestionOccasion);
              setOutfitSeason(suggestionSeason);
              setSaveOpen(true);
            }}
            aria-label={t('studio.saveOutfit')}
            className="flex h-[46px] shrink-0 items-center justify-center gap-1.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-muted)] px-4 text-[13px] font-semibold text-[var(--ink-primary)] transition active:scale-95"
          >
            <BookmarkPlus className="h-4 w-4" />
            <span>{t('studio.saveOutfit')}</span>
          </button>
        </div>
      </motion.div>

      {/* Interactive Outfit Canvas Carousels */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-[17px] font-semibold text-[var(--ink-primary)]">
              {t('studio.canvasTitle')}
            </h3>
            <p className="text-[12px] text-[var(--ink-secondary)]">{t('studio.canvasSubtitle')}</p>
          </div>
          {bySlot.full.length > 0 && (
            <button
              type="button"
              onClick={() => setUseFullPiece((v) => !v)}
              className="shrink-0 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-[11px] font-semibold text-[var(--ink-primary)]"
            >
              {useFullPiece ? t('studio.slotToggleSeparates') : t('studio.slotToggleFull')}
            </button>
          )}
        </div>

        <div className="space-y-2.5">
          {activeCanvasSlots.map((slot) => {
            const slotItems = bySlot[slot];
            if (slotItems.length === 0) return null;
            const currentId = selectedBySlot[slot];

            return (
              <div key={slot} className="card-surface rounded-3xl p-3">
                <div className="mb-2 flex items-center justify-between px-1">
                  <span className="text-[12px] font-semibold uppercase tracking-wide text-[var(--ink-tertiary)]">
                    {translateDynamic(lang, 'slot', slot)}
                  </span>
                  <div className="flex items-center gap-1">
                    {currentId && (
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedBySlot((prev) => ({ ...prev, [slot]: null }))
                        }
                        className="me-1 rounded-full bg-[var(--bg-muted)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink-secondary)]"
                      >
                        {t('studio.skipSlot')}
                      </button>
                    )}
                    {slotItems.length > 1 && (
                      <>
                        <button
                          type="button"
                          onClick={() => cycleSlot(slot, -1)}
                          aria-label="Previous"
                          className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--bg-muted)] text-[var(--ink-secondary)]"
                        >
                          <ChevronLeft className="h-3.5 w-3.5 rtl:rotate-180" />
                        </button>
                        <button
                          type="button"
                          onClick={() => cycleSlot(slot, 1)}
                          aria-label="Next"
                          className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--bg-muted)] text-[var(--ink-secondary)]"
                        >
                          <ChevronRight className="h-3.5 w-3.5 rtl:rotate-180" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <div className="no-scrollbar flex gap-2.5 overflow-x-auto pb-1">
                  {slotItems.map((item) => {
                    const selected = item.id === currentId;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() =>
                          setSelectedBySlot((prev) => ({
                            ...prev,
                            [slot]: selected ? null : item.id,
                          }))
                        }
                        className={cn(
                          'relative w-[92px] shrink-0 rounded-2xl border-2 p-1 text-start transition active:scale-95',
                          selected
                            ? 'border-[var(--ink-primary)] bg-[var(--bg-muted)]'
                            : 'border-transparent bg-transparent opacity-80'
                        )}
                      >
                        <GarmentVisual
                          item={item}
                          variant="thumb"
                          className="aspect-square w-full rounded-xl"
                        />
                        <p className="mt-1 truncate px-0.5 text-[11px] font-medium text-[var(--ink-primary)]">
                          {item.name}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Smart Suggestions */}
      <div className="space-y-3">
        <h3 className="text-[17px] font-semibold text-[var(--ink-primary)]">
          {t('studio.suggestionsTitle')}
        </h3>

        <div className="space-y-2">
          <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
            {OCCASIONS.map((occ) => (
              <button
                key={occ}
                type="button"
                onClick={() => void fetchSuggestions(occ, suggestionSeason)}
                className={cn(
                  'shrink-0 rounded-full border px-3.5 py-1.5 text-[12px] font-semibold transition',
                  suggestionOccasion === occ
                    ? 'border-[var(--ink-primary)] bg-[var(--accent-primary)] text-[var(--accent-ink)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--ink-secondary)]'
                )}
              >
                {translateDynamic(lang, 'occasion', occ)}
              </button>
            ))}
          </div>

          <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
            {SEASONS.map((season) => (
              <button
                key={season}
                type="button"
                onClick={() => void fetchSuggestions(suggestionOccasion, season)}
                className={cn(
                  'shrink-0 rounded-full border px-3 py-1 text-[11px] font-medium transition',
                  suggestionSeason === season
                    ? 'border-[var(--accent-warm)] bg-[var(--accent-warm-soft)] text-[var(--accent-warm)]'
                    : 'border-transparent bg-[var(--bg-muted)] text-[var(--ink-secondary)]'
                )}
              >
                {translateDynamic(lang, 'season', season)}
              </button>
            ))}
          </div>
        </div>

        {suggestionsLoading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="h-5 w-5 animate-spin text-[var(--ink-tertiary)]" />
          </div>
        ) : suggestions.length === 0 ? (
          <div className="studio-frame rounded-3xl px-5 py-6 text-center text-[13px] text-[var(--ink-secondary)]">
            {t('studio.suggestionsEmpty')}
          </div>
        ) : (
          <div className="no-scrollbar flex gap-3 overflow-x-auto pb-1">
            {suggestions.map((ranked, idx) => {
              const key = `sug-${idx}`;
              const pct = scorePercent(ranked);
              return (
                <div
                  key={ranked.items.map((i) => i.id).join('-')}
                  className="card-surface flex w-[236px] shrink-0 flex-col rounded-[24px] p-3"
                >
                  <div className="mb-2 flex items-center justify-between">
                    <span className="tabular-nums rounded-full bg-[var(--accent-sage-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent-sage)]">
                      {t('studio.matchScore', { score: pct })}
                    </span>
                    <span className="tabular-nums text-[11px] text-[var(--ink-tertiary)]">
                      {ranked.items.length}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {ranked.items.slice(0, 4).map((item) => (
                      <GarmentVisual
                        key={item.id}
                        item={item}
                        variant="thumb"
                        className="aspect-square w-full rounded-xl"
                      />
                    ))}
                  </div>
                  <div className="mt-3 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => loadLookIntoCanvas(ranked.items)}
                      className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)] py-2 text-[12px] font-semibold text-[var(--ink-primary)]"
                    >
                      {t('studio.loadIntoCanvas')}
                    </button>
                    <button
                      type="button"
                      disabled={wearingKey === key || !isOnline}
                      onClick={() =>
                        void handleWearItems(
                          ranked.items.map((i) => i.id),
                          key
                        )
                      }
                      className={cn(
                        'flex-1 rounded-xl py-2 text-[12px] font-semibold text-white',
                        loggedKey === key
                          ? 'bg-[var(--accent-sage)]'
                          : 'bg-[var(--accent-primary)] text-[var(--accent-ink)]'
                      )}
                    >
                      {loggedKey === key ? '✓' : t('studio.wearSuggestion')}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Saved Outfits */}
      <div className="space-y-3">
        <h3 className="text-[17px] font-semibold text-[var(--ink-primary)]">
          {t('studio.savedOutfitsTitle')}
        </h3>
        {outfits.length === 0 ? (
          <div className="studio-frame rounded-3xl px-5 py-6 text-center text-[13px] text-[var(--ink-secondary)]">
            {t('studio.savedOutfitsEmpty')}
          </div>
        ) : (
          <div className="no-scrollbar flex gap-3 overflow-x-auto pb-1">
            {outfits.map((outfit) => {
              const key = `saved-${outfit.id}`;
              return (
                <div
                  key={outfit.id}
                  className="card-surface w-[210px] shrink-0 rounded-[24px] p-3"
                >
                  <p className="truncate text-[13px] font-semibold text-[var(--ink-primary)]">
                    {outfit.name}
                  </p>
                  <p className="mb-2 text-[11px] text-[var(--ink-tertiary)]">
                    {outfit.occasion ? translateDynamic(lang, 'occasion', outfit.occasion) : ''}
                    {outfit.occasion && outfit.season ? ' · ' : ''}
                    {outfit.season ? translateDynamic(lang, 'season', outfit.season) : ''}
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {outfit.items.slice(0, 4).map((item) => (
                      <GarmentVisual
                        key={item.id}
                        item={item}
                        variant="thumb"
                        className="aspect-square rounded-xl"
                      />
                    ))}
                  </div>
                  <div className="mt-2.5 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => loadLookIntoCanvas(outfit.items)}
                      className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)] py-1.5 text-[11px] font-semibold"
                    >
                      {t('studio.loadIntoCanvas')}
                    </button>
                    <button
                      type="button"
                      disabled={wearingKey === key || !isOnline}
                      onClick={() => void handleWearSavedOutfit(outfit.id)}
                      className={cn(
                        'flex-1 rounded-xl py-1.5 text-[11px] font-semibold',
                        loggedKey === key
                          ? 'bg-[var(--accent-sage)] text-white'
                          : 'bg-[var(--accent-primary)] text-[var(--accent-ink)]'
                      )}
                    >
                      {loggedKey === key ? '✓' : t('studio.wearSuggestion')}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Save Outfit Vaul Sheet */}
      <Drawer.Root open={saveOpen} onOpenChange={setSaveOpen}>
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 z-50" />
          <Drawer.Content
            aria-describedby={undefined}
            className="fixed inset-x-0 bottom-0 z-50 mx-auto max-w-lg rounded-t-[30px] border-t outline-none"
          >
            <div className="mx-auto mt-3 h-1.5 w-11 rounded-full bg-[var(--border-strong)]" />
            <div className="flex items-center justify-between px-5 pb-2 pt-4">
              <Drawer.Title className="text-[18px] font-semibold">
                {t('studio.saveOutfit')}
              </Drawer.Title>
              <button
                type="button"
                onClick={() => setSaveOpen(false)}
                aria-label={t('common.close')}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--bg-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveOutfit} className="safe-pb-dock space-y-4 px-5 pb-8 pt-2">
              <label className="block space-y-1.5">
                <span className="text-[12px] font-medium text-[var(--ink-secondary)]">
                  {t('studio.outfitNameLabel')}
                </span>
                <input
                  type="text"
                  required
                  value={outfitName}
                  onChange={(e) => setOutfitName(e.target.value)}
                  placeholder={t('studio.outfitNamePlaceholder')}
                  className="w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 py-3 text-[14px] outline-none"
                />
              </label>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="block space-y-1">
                  <span className="text-[12px] font-medium text-[var(--ink-secondary)]">
                    {translateDynamic(lang, 'occasion', outfitOccasion)}
                  </span>
                  <select
                    value={outfitOccasion}
                    onChange={(e) => setOutfitOccasion(e.target.value as Occasion)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2.5 text-[14px] outline-none"
                  >
                    {OCCASIONS.map((o) => (
                      <option key={o} value={o}>
                        {translateDynamic(lang, 'occasion', o)}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-[12px] font-medium text-[var(--ink-secondary)]">
                    {translateDynamic(lang, 'season', outfitSeason)}
                  </span>
                  <select
                    value={outfitSeason}
                    onChange={(e) => setOutfitSeason(e.target.value as Season)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2.5 text-[14px] outline-none"
                  >
                    {SEASONS.map((s) => (
                      <option key={s} value={s}>
                        {translateDynamic(lang, 'season', s)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <button
                type="submit"
                disabled={savingOutfit}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[var(--accent-primary)] py-3.5 text-[14px] font-semibold text-[var(--accent-ink)] disabled:opacity-60"
              >
                {savingOutfit ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Check className="h-4 w-4" />
                )}
                <span>{t('common.save')}</span>
              </button>
            </form>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    </section>
  );
}
