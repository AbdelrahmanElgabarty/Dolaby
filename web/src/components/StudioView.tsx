import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Drawer } from 'vaul';
import {
  BookmarkPlus,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  Loader2,
  Plus,
  Sparkles,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { GarmentVisual } from './GarmentVisual';
import { useIsDesktop } from '../hooks/useIsDesktop';
import { cn } from '../lib/cn';
import { ApiError } from '../lib/api';
import {
  getColorHex,
  getSlotOfCategory,
  OCCASIONS,
  SEASONS,
  STUDIO_CANVAS_SLOTS,
} from '../lib/constants';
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
  const isDesktop = useIsDesktop();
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
  const [focusedSlot, setFocusedSlot] = useState<OutfitSlot>('top');
  const [wearingKey, setWearingKey] = useState<string | null>(null);
  const [loggedKey, setLoggedKey] = useState<string | null>(null);

  // Save outfit sheet / modal state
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

  // Keep focusedSlot valid when switching between Separates and Full Piece mode
  useEffect(() => {
    if (!activeCanvasSlots.includes(focusedSlot)) {
      setFocusedSlot(activeCanvasSlots[0]);
    }
  }, [activeCanvasSlots, focusedSlot]);

  // Close Save Outfit dialog on Escape on desktop
  useEffect(() => {
    if (!saveOpen || !isDesktop) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSaveOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [saveOpen, isDesktop]);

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

  const todayLabel = new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'ar-EG', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  }).format(new Date());

  const saveFormContent = (
    <form onSubmit={handleSaveOutfit} className="safe-pb-dock space-y-4 px-5 pb-8 pt-2 lg:pb-6">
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
          className="w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 py-3 text-[14px] outline-none focus:border-[var(--ink-primary)]"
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
            className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2.5 text-[14px] outline-none focus:border-[var(--ink-primary)]"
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
            className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2.5 text-[14px] outline-none focus:border-[var(--ink-primary)]"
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
  );

  if (items.length === 0) {
    const starterSlots = [
      { key: 'top', label: t('slot.top') },
      { key: 'bottom', label: t('slot.bottom') },
      { key: 'outerwear', label: t('slot.outerwear') },
      { key: 'shoes', label: t('slot.shoes') },
    ];
    return (
      <section className="safe-pb-content mx-auto max-w-lg space-y-5 px-4 pt-4 md:max-w-none md:px-6 md:pt-6 lg:max-w-[1440px] lg:px-8 lg:py-8">
        {/* Top studio bar */}
        <div className="hidden items-center justify-between gap-4 md:flex">
          <div>
            <p className="text-[12px] font-medium text-[var(--ink-tertiary)]">{todayLabel}</p>
            <h1 className="text-[28px] font-bold tracking-tight text-[var(--ink-primary)]">
              {t('nav.studio')}
            </h1>
          </div>
          <button
            type="button"
            onClick={() => setSnapOpen(true)}
            className="inline-flex items-center gap-2 rounded-full bg-[var(--accent-primary)] px-5 py-2.5 text-[13px] font-semibold text-[var(--accent-ink)] shadow-sm transition hover:opacity-95 active:scale-95"
          >
            <Camera className="h-4 w-4" />
            <span>{t('studio.emptyHeroCta')}</span>
          </button>
        </div>

        {/* Full-width Studio workspace grid */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-stretch">
          {/* Start: Hero + Interactive Starter Outfit Canvas */}
          <div className="card-surface relative overflow-hidden rounded-[28px] p-6 lg:col-span-7 lg:flex lg:flex-col lg:justify-between lg:p-8">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-24 end-[-10%] h-72 w-72 rounded-full opacity-20 blur-3xl"
              style={{ background: 'radial-gradient(circle, var(--accent-primary) 0%, transparent 70%)' }}
            />
            <div className="relative z-10 max-w-xl">
              <div className="mb-4 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--accent-warm-soft)] text-[var(--accent-primary)]">
                <Camera className="h-6 w-6" />
              </div>
              <h2 className="text-[24px] font-bold tracking-tight text-[var(--ink-primary)] lg:text-[30px]">
                {t('studio.emptyHeroTitle')}
              </h2>
              <p className="mt-2 text-[14px] leading-relaxed text-[var(--ink-secondary)] lg:text-[15px]">
                {t('studio.emptyHeroDesc')}
              </p>
              <div className="mt-5 flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => setSnapOpen(true)}
                  className="inline-flex items-center gap-2 rounded-full bg-[var(--accent-primary)] px-6 py-3 text-[14px] font-semibold text-[var(--accent-ink)] transition hover:opacity-95 active:scale-95"
                >
                  <Camera className="h-4 w-4" />
                  <span>{t('studio.emptyHeroCta')}</span>
                </button>
              </div>
            </div>

            {/* Interactive 4-Slot Starter Canvas */}
            <div className="relative z-10 mt-7">
              <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-tertiary)]">
                {lang === 'ar-EG' ? 'ابدأ بأول طقم' : lang === 'ar' ? 'ابدأ بأول إطلالة' : 'Build your first look'}
              </p>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {starterSlots.map((slot) => (
                  <button
                    key={slot.key}
                    type="button"
                    onClick={() => setSnapOpen(true)}
                    className="group flex aspect-[4/5] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)]/70 p-3 text-center transition hover:border-[var(--accent-primary)] hover:bg-[var(--accent-warm-soft)]"
                  >
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--bg-surface)] text-[var(--ink-tertiary)] shadow-xs transition group-hover:bg-[var(--accent-primary)] group-hover:text-[var(--accent-ink)]">
                      <Plus className="h-4 w-4" />
                    </span>
                    <span className="text-[12px] font-semibold text-[var(--ink-secondary)] group-hover:text-[var(--ink-primary)]">
                      {slot.label}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* End: Quick Start Steps + Highlights */}
          <div className="flex flex-col gap-4 lg:col-span-5">
            <div className="card-surface flex-1 rounded-[28px] p-5 lg:p-6">
              <p className="mb-4 text-[13px] font-semibold text-[var(--ink-primary)]">
                {lang === 'ar-EG' ? 'إزاي تبدأ في دقيقة' : lang === 'ar' ? 'كيف تبدأ في دقيقة' : 'Quick start in 3 steps'}
              </p>
              <div className="space-y-3.5">
                {[
                  {
                    step: '01',
                    title: lang === 'ar-EG' ? 'صوّر أو اسحب صور هدومك' : lang === 'ar' ? 'صوّر أو اسحب صور ملابسك' : 'Snap or drop garment photos',
                    desc: lang === 'ar-EG' ? 'JPEG أو PNG أو WebP — بنمسح اللوكيشن تلقائي قبل الرفع.' : lang === 'ar' ? 'JPEG أو PNG أو WebP — تُحذف بيانات الموقع تلقائياً.' : 'JPEG, PNG, or WebP — EXIF & GPS stripped automatically.',
                  },
                  {
                    step: '02',
                    title: lang === 'ar-EG' ? 'تتظبط صور استوديو لوحدها' : lang === 'ar' ? 'تُجهّز كصور استوديو' : 'Framed as clean studio flat-lays',
                    desc: lang === 'ar-EG' ? 'اختار بين الصورة الأصلية وصورة الاستوديو في أي وقت.' : lang === 'ar' ? 'بدّل بين الصورة الأصلية والمسطّحة في أي وقت.' : 'Toggle Original vs. Flat-Lay anytime on each item.',
                  },
                  {
                    step: '03',
                    title: lang === 'ar-EG' ? 'ركّب أطقمك واعرف ناقصك إيه' : lang === 'ar' ? 'نسّق إطلالاتك واكتشف النواقص' : 'Build looks & spot wardrobe gaps',
                    desc: lang === 'ar-EG' ? 'دولابك بيحسب سعر اللبسة والقطع اللي ملبستهاش.' : lang === 'ar' ? 'تابع التكلفة لكل لبسة والقطع غير المرتداة.' : 'Track cost-per-wear and readiness across every occasion.',
                  },
                ].map((item) => (
                  <div
                    key={item.step}
                    className="flex items-start gap-3.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-3.5"
                  >
                    <span className="tabular-nums flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-warm-soft)] text-[12px] font-bold text-[var(--accent-primary)]">
                      {item.step}
                    </span>
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold text-[var(--ink-primary)]">{item.title}</p>
                      <p className="mt-0.5 text-[12px] leading-relaxed text-[var(--ink-secondary)]">{item.desc}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="card-surface rounded-[24px] p-4 lg:p-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-[13px] font-semibold text-[var(--ink-primary)]">
                    {lang === 'ar-EG' ? 'كله متسيّف على كل أجهزتك' : lang === 'ar' ? 'محفوظ دائماً على كل أجهزتك' : 'Synced across all your devices'}
                  </p>
                  <p className="mt-0.5 text-[12px] text-[var(--ink-secondary)]">
                    {lang === 'ar-EG' ? 'ضيف حتة على موبايلك، هتلاقيها عاللاب علطول.' : lang === 'ar' ? 'أضف قطعة من هاتفك وستظهر على حاسوبك فوراً.' : 'Add from your phone, see it instantly on desktop.'}
                  </p>
                </div>
                <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--accent-sage)]" />
              </div>
            </div>
          </div>
        </div>
      </section>
    );
  }

  const pickerItems = bySlot[focusedSlot] ?? [];

  return (
    <section className="safe-pb-content mx-auto max-w-lg space-y-6 px-4 pt-4 lg:max-w-[1440px] lg:space-y-7 lg:px-6 lg:pt-6 xl:px-8">
      {/* Greeting header */}
      <div className="flex items-end justify-between gap-2">
        <div>
          <p className="text-[12px] font-medium text-[var(--ink-tertiary)]">{todayLabel}</p>
          <h2 className="text-[24px] font-bold tracking-tight text-[var(--ink-primary)] lg:text-[28px]">
            {t('studio.greeting')}
          </h2>
        </div>
        <div className="flex items-center gap-2">
          {bySlot.full.length > 0 && (
            <button
              type="button"
              onClick={() => setUseFullPiece((v) => !v)}
              className="hidden shrink-0 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-[12px] font-semibold text-[var(--ink-primary)] transition hover:border-[var(--border-strong)] lg:inline-flex"
            >
              {useFullPiece ? t('studio.slotToggleSeparates') : t('studio.slotToggleFull')}
            </button>
          )}
          <span className="tabular-nums rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-[12px] font-semibold text-[var(--ink-secondary)]">
            {items.length === 1
              ? t('common.itemCountOne')
              : t('common.itemsCount', { count: items.length })}
          </span>
        </div>
      </div>

      {/* Responsive Workspace: single column on mobile, 2-column side-by-side on desktop */}
      <div className="space-y-6 lg:grid lg:grid-cols-12 lg:items-start lg:gap-6 lg:space-y-0">
        {/* START SIDE: Visual Outfit Canvas (Wear Today hero + live layered flat-lay slots) */}
        <div className="space-y-6 lg:sticky lg:top-6 lg:col-span-7 lg:space-y-4">
          {/* Mobile Hero Collage Card (hidden on lg+) */}
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ type: 'spring', stiffness: 320, damping: 28 }}
            className="card-surface overflow-hidden rounded-[28px] p-4 lg:hidden"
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

          {/* Desktop Editorial Outfit Canvas Board (visible on lg+) */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ type: 'spring', stiffness: 320, damping: 28 }}
            className="card-surface hidden overflow-hidden rounded-[30px] p-5 lg:block xl:p-6"
          >
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-[var(--accent-warm)]" />
                  <h3 className="text-[17px] font-semibold text-[var(--ink-primary)]">
                    {t('studio.canvasTitle')}
                  </h3>
                </div>
                <p className="mt-0.5 text-[12px] text-[var(--ink-secondary)]">
                  {t('studio.featuredLook')} · {t('studio.selectedPieces', { count: canvasItems.length })}
                </p>
              </div>
              {canvasItems.length > 0 && (
                <span className="tabular-nums rounded-full bg-[var(--bg-muted)] px-3 py-1 text-[11px] font-semibold text-[var(--ink-secondary)]">
                  {canvasItems.length} / {activeCanvasSlots.length}
                </span>
              )}
            </div>

            {/* Live Layered Flat-Lay Slot Board */}
            <div
              className={cn(
                'grid gap-3.5',
                useFullPiece ? 'grid-cols-3' : 'grid-cols-2'
              )}
            >
              {activeCanvasSlots.map((slot) => {
                const slotId = selectedBySlot[slot];
                const slotItem = slotId ? items.find((i) => i.id === slotId) ?? null : null;
                const isFocused = focusedSlot === slot;
                const hasCandidates = bySlot[slot].length > 0;

                return (
                  <div
                    key={slot}
                    role="button"
                    tabIndex={0}
                    onClick={() => setFocusedSlot(slot)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setFocusedSlot(slot);
                      }
                    }}
                    className={cn(
                      'group relative flex flex-col overflow-hidden rounded-[24px] border-2 bg-[var(--bg-canvas)] p-2.5 text-start transition outline-none',
                      isFocused
                        ? 'border-[var(--ink-primary)] shadow-[var(--shadow-card)]'
                        : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                    )}
                  >
                    <div className="mb-2 flex items-center justify-between gap-2 px-1">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-tertiary)]">
                        {translateDynamic(lang, 'slot', slot)}
                      </span>
                      <div className="flex items-center gap-1">
                        {slotItem && (
                          <>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openItem(slotItem.id);
                              }}
                              aria-label={t('closet.inspectorTitle')}
                              className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--bg-surface)] text-[var(--ink-secondary)] opacity-80 transition hover:text-[var(--ink-primary)] hover:opacity-100"
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedBySlot((prev) => ({ ...prev, [slot]: null }));
                              }}
                              aria-label={t('common.clear')}
                              className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--bg-surface)] text-[var(--ink-secondary)] opacity-80 transition hover:text-[var(--accent-danger)] hover:opacity-100"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {slotItem ? (
                      <>
                        <GarmentVisual
                          item={slotItem}
                          variant="flatlay"
                          className="aspect-[4/3.4] w-full rounded-[18px]"
                        />
                        <div className="mt-2 flex items-center justify-between gap-2 px-1">
                          <p className="truncate text-[13px] font-semibold text-[var(--ink-primary)]">
                            {slotItem.name}
                          </p>
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full border border-black/15"
                            style={{ backgroundColor: getColorHex(slotItem.color) }}
                          />
                        </div>
                      </>
                    ) : (
                      <div className="flex aspect-[4/3.4] w-full flex-col items-center justify-center gap-2 rounded-[18px] border border-dashed border-[var(--border-strong)] bg-[var(--bg-studio)]/50 px-3 text-center">
                        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--bg-surface)] text-[var(--ink-tertiary)]">
                          <Plus className="h-4 w-4" />
                        </span>
                        <span className="text-[12px] font-medium text-[var(--ink-tertiary)]">
                          {hasCandidates
                            ? t('studio.emptySlot', { slot: translateDynamic(lang, 'slot', slot) })
                            : t('common.none')}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* 1-Tap Wear Today & Save Outfit Actions */}
            <div className="mt-5 flex items-center gap-3">
              <button
                type="button"
                disabled={wearingKey === 'hero' || !isOnline || heroLookItems.length === 0}
                onClick={() => void handleWearItems(heroLookItems.map((i) => i.id), 'hero')}
                className={cn(
                  'flex flex-1 items-center justify-center gap-2 rounded-2xl py-3.5 text-[14px] font-semibold transition active:scale-[0.98] disabled:opacity-60',
                  loggedKey === 'hero'
                    ? 'bg-[var(--accent-sage)] text-white'
                    : 'bg-[var(--accent-primary)] text-[var(--accent-ink)] hover:opacity-95'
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
                className="flex h-[48px] shrink-0 items-center justify-center gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-muted)] px-5 text-[13px] font-semibold text-[var(--ink-primary)] transition hover:border-[var(--border-strong)] active:scale-95"
              >
                <BookmarkPlus className="h-4 w-4" />
                <span>{t('studio.saveOutfit')}</span>
              </button>
            </div>
          </motion.div>

          {/* Mobile Interactive Outfit Canvas Carousels (hidden on lg+) */}
          <div className="space-y-3 lg:hidden">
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
        </div>

        {/* END SIDE: Quick Slot Picker + Smart Suggestions Panel */}
        <div className="space-y-6 lg:col-span-5 lg:space-y-5">
          {/* Desktop Quick Slot Picker (visible on lg+) */}
          <div className="card-surface hidden rounded-[28px] p-5 lg:block">
            <div className="mb-3">
              <h3 className="text-[16px] font-semibold text-[var(--ink-primary)]">
                {t('studio.pickerTitle')}
              </h3>
              <p className="text-[12px] text-[var(--ink-secondary)]">
                {t('studio.pickerSubtitle')}
              </p>
            </div>

            {/* Slot tabs */}
            <div className="no-scrollbar mb-3 flex gap-1.5 overflow-x-auto">
              {activeCanvasSlots.map((slot) => {
                const count = bySlot[slot].length;
                const active = focusedSlot === slot;
                return (
                  <button
                    key={slot}
                    type="button"
                    onClick={() => setFocusedSlot(slot)}
                    className={cn(
                      'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] font-semibold transition',
                      active
                        ? 'border-[var(--ink-primary)] bg-[var(--accent-primary)] text-[var(--accent-ink)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)]'
                    )}
                  >
                    <span>{translateDynamic(lang, 'slot', slot)}</span>
                    <span className="tabular-nums text-[10px] opacity-75">{count}</span>
                  </button>
                );
              })}
            </div>

            {pickerItems.length === 0 ? (
              <div className="studio-frame rounded-2xl px-4 py-8 text-center text-[12px] text-[var(--ink-secondary)]">
                {t('closet.noMatchesTitle')}
              </div>
            ) : (
              <div className="grid max-h-[300px] grid-cols-3 gap-2.5 overflow-y-auto pe-1 xl:grid-cols-4">
                {pickerItems.map((item) => {
                  const selected = selectedBySlot[focusedSlot] === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() =>
                        setSelectedBySlot((prev) => ({
                          ...prev,
                          [focusedSlot]: selected ? null : item.id,
                        }))
                      }
                      aria-pressed={selected}
                      className={cn(
                        'group flex flex-col rounded-2xl border-2 p-1.5 text-start transition active:scale-95',
                        selected
                          ? 'border-[var(--ink-primary)] bg-[var(--bg-muted)]'
                          : 'border-transparent bg-[var(--bg-canvas)] hover:border-[var(--border-strong)]'
                      )}
                    >
                      <GarmentVisual
                        item={item}
                        variant="thumb"
                        className="aspect-square w-full rounded-xl"
                      />
                      <p className="mt-1.5 truncate px-0.5 text-[11px] font-medium text-[var(--ink-primary)]">
                        {item.name}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Smart Suggestions Panel (mobile carousel, desktop stacked card) */}
          <div className="space-y-3 lg:rounded-[28px] lg:border lg:border-[var(--border-subtle)] lg:bg-[var(--bg-surface)] lg:p-5 lg:shadow-[var(--shadow-card)]">
            <h3 className="text-[17px] font-semibold text-[var(--ink-primary)] lg:text-[16px]">
              {t('studio.suggestionsTitle')}
            </h3>

            <div className="space-y-2">
              <div className="no-scrollbar flex gap-1.5 overflow-x-auto lg:flex-wrap">
                {OCCASIONS.map((occ) => (
                  <button
                    key={occ}
                    type="button"
                    onClick={() => void fetchSuggestions(occ, suggestionSeason)}
                    className={cn(
                      'shrink-0 rounded-full border px-3.5 py-1.5 text-[12px] font-semibold transition',
                      suggestionOccasion === occ
                        ? 'border-[var(--ink-primary)] bg-[var(--accent-primary)] text-[var(--accent-ink)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--ink-secondary)] lg:bg-[var(--bg-canvas)]'
                    )}
                  >
                    {translateDynamic(lang, 'occasion', occ)}
                  </button>
                ))}
              </div>

              <div className="no-scrollbar flex gap-1.5 overflow-x-auto lg:flex-wrap">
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
              <div className="studio-frame rounded-3xl px-5 py-6 text-center text-[13px] text-[var(--ink-secondary)] lg:rounded-2xl">
                {t('studio.suggestionsEmpty')}
              </div>
            ) : (
              <div className="no-scrollbar flex gap-3 overflow-x-auto pb-1 lg:grid lg:max-h-[420px] lg:grid-cols-2 lg:overflow-y-auto lg:overflow-x-visible lg:pe-1">
                {suggestions.map((ranked, idx) => {
                  const key = `sug-${idx}`;
                  const pct = scorePercent(ranked);
                  return (
                    <div
                      key={ranked.items.map((i) => i.id).join('-')}
                      className="card-surface flex w-[236px] shrink-0 flex-col rounded-[24px] p-3 lg:w-auto lg:rounded-2xl lg:bg-[var(--bg-canvas)] lg:shadow-none"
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
                          className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)] py-2 text-[12px] font-semibold text-[var(--ink-primary)] transition hover:border-[var(--border-strong)]"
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
                            'flex-1 rounded-xl py-2 text-[12px] font-semibold transition',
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
        </div>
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
          <div className="no-scrollbar flex gap-3 overflow-x-auto pb-1 lg:grid lg:grid-cols-3 lg:gap-4 lg:overflow-x-visible xl:grid-cols-4">
            {outfits.map((outfit) => {
              const key = `saved-${outfit.id}`;
              return (
                <div
                  key={outfit.id}
                  className="card-surface w-[210px] shrink-0 rounded-[24px] p-3 lg:w-auto"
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
                      className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)] py-1.5 text-[11px] font-semibold transition hover:border-[var(--border-strong)]"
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

      {/* Save Outfit Modal (Desktop) / Vaul Drawer (Mobile) */}
      {isDesktop ? (
        <AnimatePresence>
          {saveOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-6">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setSaveOpen(false)}
                className="fixed inset-0 bg-black/45 backdrop-blur-xs dark:bg-black/68"
              />
              <motion.div
                role="dialog"
                aria-modal="true"
                aria-label={t('studio.saveOutfit')}
                initial={{ opacity: 0, scale: 0.96, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: 8 }}
                transition={{ duration: 0.18, ease: 'easeOut' }}
                className="relative z-10 w-full max-w-md overflow-hidden rounded-[28px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl"
              >
                <div className="flex items-center justify-between px-5 pb-2 pt-5">
                  <h3 className="text-[18px] font-semibold text-[var(--ink-primary)]">
                    {t('studio.saveOutfit')}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setSaveOpen(false)}
                    aria-label={t('common.close')}
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--bg-muted)] text-[var(--ink-secondary)]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                {saveFormContent}
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      ) : (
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
              {saveFormContent}
            </Drawer.Content>
          </Drawer.Portal>
        </Drawer.Root>
      )}
    </section>
  );
}
