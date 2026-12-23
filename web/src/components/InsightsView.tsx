import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertCircle,
  CalendarDays,
  Check,
  Plus,
  RefreshCw,
  Sparkles,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import { GarmentVisual } from './GarmentVisual';
import { cn } from '../lib/cn';
import { getColorHex, OCCASIONS, OUTFIT_SLOTS, SEASONS, todayDateKey } from '../lib/constants';
import { translateDynamic } from '../lib/i18n';
import { useUiStore } from '../store/useUiStore';
import { useWardrobeStore } from '../store/useWardrobeStore';
import type { Item, Occasion } from '../lib/types';

function addDaysToKey(dateKey: string, delta: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

const TRACKED_CATEGORIES_KEY = 'dolaby:trackedReadinessCategories';

function readTrackedCategories(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(TRACKED_CATEGORIES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
    }
  } catch {
    // Ignore storage errors.
  }
  return [];
}

function saveTrackedCategories(categories: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(TRACKED_CATEGORIES_KEY, JSON.stringify(categories));
  } catch {
    // Ignore storage errors.
  }
}

export function InsightsView() {
  const { lang, resolvedTheme, isOnline, openItem, t } = useUiStore();
  const { items, archivedItems, gaps, wearLogs, wearStats, refreshGapsAndWear } = useWardrobeStore();

  const [selectedOccasion, setSelectedOccasion] = useState<string | null>(null);
  const [trackedCategories, setTrackedCategories] = useState<string[]>(() =>
    readTrackedCategories()
  );
  const [editingCategories, setEditingCategories] = useState(false);
  const [customCategoryInput, setCustomCategoryInput] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const seasonCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const s of SEASONS) counts[s] = 0;
    for (const item of items) {
      const cleaned = item.season.trim().toLowerCase();
      if (cleaned === 'all' || cleaned === 'all season' || cleaned === 'all seasons') {
        for (const season of SEASONS) counts[season] += 1;
        continue;
      }
      const parts = cleaned.split(/[,/|]+/).map((p) => p.trim());
      for (const part of parts) {
        if (part === 'fall') {
          counts.autumn = (counts.autumn ?? 0) + 1;
        } else if (part in counts) {
          counts[part] += 1;
        }
      }
    }
    return SEASONS.map((season) => ({ season, count: counts[season] ?? 0 }));
  }, [items]);

  const toggleTrackedCategory = (cat: string) => {
    const key = cat.trim().toLowerCase();
    if (!key) return;
    setTrackedCategories((prev) => {
      const next = prev.includes(key) ? prev.filter((c) => c !== key) : [...prev, key];
      saveTrackedCategories(next);
      return next;
    });
  };

  const addCustomCategory = () => {
    const trimmed = customCategoryInput.trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    setTrackedCategories((prev) => {
      const next = prev.includes(key) ? prev : [...prev, key];
      saveTrackedCategories(next);
      return next;
    });
    setCustomCategoryInput('');
  };

  const itemMap = useMemo(() => {
    const map = new Map<number, Item>();
    for (const item of [...items, ...archivedItems]) {
      map.set(item.id, item);
    }
    return map;
  }, [items, archivedItems]);

  const recentDays = useMemo(() => {
    const today = todayDateKey();
    const counts = new Map<string, number>();
    for (const log of wearLogs) {
      counts.set(log.wornOn, (counts.get(log.wornOn) ?? 0) + 1);
    }
    return Array.from({ length: 14 }, (_, idx) => {
      const key = addDaysToKey(today, idx - 13);
      const dt = new Date(`${key}T12:00:00Z`);
      return {
        key,
        dayNum: dt.getUTCDate(),
        weekday: new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'ar-EG', {
          weekday: 'narrow',
          timeZone: 'UTC',
        }).format(dt),
        count: counts.get(key) ?? 0,
        isToday: key === today,
      };
    });
  }, [wearLogs, lang]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshGapsAndWear();
    } finally {
      setRefreshing(false);
    }
  };

  const summary = gaps?.ownership.summary;
  const colorBalance = gaps?.ownership.colorBalance;
  const unlocks = gaps?.outfitUnlocks.recommendations ?? [];
  const [showSuggestions, setShowSuggestions] = useState(false);
  const cpwBest = gaps?.ownership.costPerWear.bestValue ?? [];
  const cpwHigh = gaps?.ownership.costPerWear.highestUnamortized ?? [];
  const unwornAlerts = gaps?.ownership.unwornAlerts ?? [];

  const pieData = useMemo(() => {
    if (!colorBalance || colorBalance.totalItems === 0) return [];
    return [
      {
        name: t('insights.neutral'),
        value: colorBalance.neutralCount,
        color: resolvedTheme === 'dark' ? '#A8A196' : '#57534E',
      },
      {
        name: t('insights.accent'),
        value: colorBalance.accentCount,
        color: resolvedTheme === 'dark' ? '#DF8A66' : '#C26D4A',
      },
    ];
  }, [colorBalance, resolvedTheme, t]);

  const cpwChartData = useMemo(() => {
    const source = cpwBest.length >= 2 ? cpwBest : cpwHigh;
    return source.slice(0, 5).map((entry) => ({
      name: entry.name.length > 12 ? `${entry.name.slice(0, 11)}…` : entry.name,
      cpw: entry.costPerWear ?? 0,
      itemId: entry.itemId,
    }));
  }, [cpwBest, cpwHigh]);

  const tooltipBg = resolvedTheme === 'dark' ? '#181715' : '#FFFFFF';
  const tooltipBorder = resolvedTheme === 'dark' ? '#2E2B27' : '#E4DFD6';
  const inkColor = resolvedTheme === 'dark' ? '#F5F2EC' : '#1C1917';
  const mutedInk = resolvedTheme === 'dark' ? '#A8A196' : '#6B655D';

  return (
    <section className="safe-pb-content mx-auto max-w-lg space-y-5 px-4 pt-4 lg:max-w-[1440px] lg:space-y-6 lg:px-6 lg:pt-6 xl:px-8">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-[24px] font-bold tracking-tight text-[var(--ink-primary)] lg:text-[28px]">
            {t('insights.title')}
          </h2>
          <p className="text-[12px] text-[var(--ink-secondary)]">{t('insights.subtitle')}</p>
        </div>
        <button
          type="button"
          disabled={!isOnline || refreshing}
          onClick={() => void handleRefresh()}
          aria-label={t('insights.refresh')}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--ink-secondary)] transition hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)] disabled:opacity-50"
        >
          <RefreshCw className={cn('h-4 w-4', refreshing && 'animate-spin')} />
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-4">
        <div className="card-surface rounded-3xl p-4">
          <p className="text-[11px] font-medium text-[var(--ink-tertiary)]">
            {t('insights.kpiActive')}
          </p>
          <p className="tabular-nums mt-1 text-[24px] font-bold text-[var(--ink-primary)]">
            {summary?.totalActiveItems ?? items.length}
          </p>
        </div>
        <div className="card-surface rounded-3xl p-4">
          <p className="text-[11px] font-medium text-[var(--ink-tertiary)]">
            {t('insights.kpiCoverage')}
          </p>
          <p className="tabular-nums mt-1 text-[24px] font-bold text-[var(--accent-sage)]">
            {gaps ? `${Math.round(gaps.coverage.coveragePercent)}%` : '—'}
          </p>
        </div>
        <div className="card-surface rounded-3xl p-4">
          <p className="text-[11px] font-medium text-[var(--ink-tertiary)]">
            {t('insights.kpiValue')}
          </p>
          <p className="tabular-nums mt-1 text-[22px] font-bold text-[var(--ink-primary)]">
            {summary && summary.totalWardrobeValue > 0
              ? t('common.currency', { value: Math.round(summary.totalWardrobeValue) })
              : '—'}
          </p>
        </div>
        <div className="card-surface rounded-3xl p-4">
          <p className="text-[11px] font-medium text-[var(--ink-tertiary)]">
            {t('insights.kpiCpw')}
          </p>
          <p className="tabular-nums mt-1 text-[22px] font-bold text-[var(--accent-warm)]">
            {summary?.averageCostPerWear != null
              ? t('common.currency', { value: summary.averageCostPerWear.toFixed(0) })
              : '—'}
          </p>
        </div>
      </div>

      {/* Row 2: Outfit-Unlock Recommendations beside Coverage Matrix / Hard Gaps */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-stretch">
        {/* Outfit-Unlock Recommendations */}
        <div
          className={cn(
            'card-surface rounded-[28px] p-4 lg:p-5',
            gaps ? 'lg:col-span-5' : 'lg:col-span-12'
          )}
        >
        <div className="mb-3 flex items-start justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-1.5 text-[16px] font-semibold text-[var(--ink-primary)]">
              <Sparkles className="h-4 w-4 text-[var(--accent-warm)]" />
              <span>{t('insights.unlocksTitle')}</span>
            </h3>
            <p className="text-[12px] text-[var(--ink-secondary)]">
              {showSuggestions && gaps
                ? t('insights.unlockBaseline', { count: gaps.outfitUnlocks.baselineOutfitCount })
                : lang === 'ar-EG'
                  ? 'اختياري — دوس لو عايز تطلّع اقتراحات لدولابك.'
                  : 'Optional — generate ideas only when you want them.'}
            </p>
          </div>
          {showSuggestions && (
            <button
              type="button"
              onClick={() => setShowSuggestions(false)}
              className="shrink-0 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1 text-[11px] font-semibold text-[var(--ink-secondary)] transition hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
            >
              {lang === 'ar-EG' ? 'إخفاء' : 'Hide'}
            </button>
          )}
        </div>

        {!showSuggestions ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl bg-[var(--bg-canvas)] px-4 py-6 text-center">
            <p className="max-w-xs text-[13px] text-[var(--ink-secondary)]">
              {lang === 'ar-EG'
                ? 'مش بنعرض اقتراحات تلقائي — دوس هنا لو حابب تجرّب تطلّع أفكار لقطع جديدة.'
                : 'No automatic suggestions. Tap below if you want to generate ideas for your closet.'}
            </p>
            <button
              type="button"
              onClick={() => setShowSuggestions(true)}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-primary)] px-4 py-2 text-[12px] font-semibold text-[var(--accent-ink)] transition active:scale-95"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{lang === 'ar-EG' ? 'اقترحلي قطع' : 'Generate suggestions'}</span>
            </button>
          </div>
        ) : unlocks.length === 0 ? (
          <p className="rounded-2xl bg-[var(--bg-canvas)] px-4 py-5 text-center text-[13px] text-[var(--ink-secondary)]">
            {t('insights.unlockEmpty')}
          </p>
        ) : (
          <div className="space-y-2.5">
            {unlocks.slice(0, 6).map((rec) => {
              const title = `${translateDynamic(lang, 'color', rec.color)} ${translateDynamic(
                lang,
                'cat',
                rec.category
              )}`;
              const badge =
                rec.unlockedCount === 1
                  ? t('insights.unlockBadgeOne')
                  : t('insights.unlockBadge', { count: rec.unlockedCount });

              return (
                <div
                  key={rec.id}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className="h-9 w-9 shrink-0 rounded-xl border border-black/15"
                      style={{ backgroundColor: getColorHex(rec.color) }}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-[14px] font-semibold text-[var(--ink-primary)]">
                        {title}
                      </p>
                      <p className="truncate text-[11px] text-[var(--ink-secondary)]">
                        {translateDynamic(lang, 'season', rec.season)} ·{' '}
                        {rec.sampleOccasions
                          .map((o) => translateDynamic(lang, 'occasion', o))
                          .join(' / ')}
                      </p>
                    </div>
                  </div>
                  <span className="tabular-nums shrink-0 rounded-full bg-[var(--accent-sage-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-sage)]">
                    {badge}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Wardrobe Readiness (simple Occasion summary, detailed grid hidden by default) */}
      {gaps && (
        <div className="card-surface rounded-[28px] p-4 lg:col-span-7 lg:p-5">
          <div className="mb-3 flex items-start justify-between gap-2">
            <div>
              <h3 className="text-[16px] font-semibold text-[var(--ink-primary)]">
                {lang === 'ar-EG' ? 'دولابك جاهز قد إيه' : lang === 'ar' ? 'جاهزية خزانتك' : 'Wardrobe readiness'}
              </h3>
              <p className="text-[12px] text-[var(--ink-secondary)]">
                {trackedCategories.length === 0
                  ? lang === 'ar-EG'
                    ? 'اختار المناسبات أو الأقسام اللي عايز تتابعها، أو زوّد قسم جديد.'
                    : lang === 'ar'
                      ? 'اختر المناسبات أو الفئات التي تريد متابعتها، أو أضف فئة جديدة.'
                      : 'Choose the categories you care about, or add your own.'
                  : lang === 'ar-EG'
                    ? 'دوس على أي قسم عشان تشوف إيه اللي ناقصك من غير زحمة.'
                    : lang === 'ar'
                      ? 'اضغط على أي فئة لمعرفة القطع الناقصة ببساطة.'
                      : 'Tap any category to see what piece types you’re missing.'}
              </p>
            </div>
            {trackedCategories.length > 0 && (
              <button
                type="button"
                onClick={() => setEditingCategories((v) => !v)}
                className="shrink-0 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1 text-[11px] font-semibold text-[var(--ink-secondary)] transition hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
              >
                {editingCategories
                  ? lang === 'ar-EG'
                    ? 'خلصت'
                    : lang === 'ar'
                      ? 'تم'
                      : 'Done'
                  : lang === 'ar-EG'
                    ? 'تعديل'
                    : lang === 'ar'
                      ? 'تعديل'
                      : 'Manage'}
              </button>
            )}
          </div>

          {(trackedCategories.length === 0 || editingCategories) && (
            <div className="mb-3 rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)]/70 p-3.5">
              <div className="flex flex-wrap gap-1.5">
                {OCCASIONS.map((occ) => {
                  const active = trackedCategories.includes(occ);
                  return (
                    <button
                      key={occ}
                      type="button"
                      onClick={() => toggleTrackedCategory(occ)}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] font-semibold transition active:scale-95',
                        active
                          ? 'border-[var(--ink-primary)] bg-[var(--accent-primary)] text-[var(--accent-ink)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)]'
                      )}
                    >
                      {active ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                      <span>{translateDynamic(lang, 'occasion', occ)}</span>
                    </button>
                  );
                })}
              </div>

              <div className="mt-2.5 flex items-center gap-2">
                <input
                  type="text"
                  value={customCategoryInput}
                  onChange={(e) => setCustomCategoryInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addCustomCategory();
                    }
                  }}
                  placeholder={
                    lang === 'ar-EG'
                      ? 'زوّد قسم (مثلاً: جامعة، جيم، سفر)'
                      : lang === 'ar'
                        ? 'أضف فئة (مثل: جامعة، رياضة، سفر)'
                        : 'Add custom category (e.g. Uni, Gym, Travel)'
                  }
                  className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-[12px] outline-none focus:border-[var(--ink-primary)]"
                />
                <button
                  type="button"
                  onClick={addCustomCategory}
                  className="inline-flex h-[34px] shrink-0 items-center gap-1 rounded-xl bg-[var(--accent-primary)] px-3 text-[12px] font-semibold text-[var(--accent-ink)] transition active:scale-95"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{lang === 'ar-EG' ? 'إضافة' : lang === 'ar' ? 'إضافة' : 'Add'}</span>
                </button>
              </div>
            </div>
          )}

          {trackedCategories.length > 0 && (
            <div className="space-y-2.5">
              {trackedCategories.map((cat) => {
                const isBuiltIn = OCCASIONS.includes(cat as Occasion);
                let filled = 0;
                let total = 0;
                const uniqueMissingSlots: string[] = [];

                if (isBuiltIn) {
                  const occ = cat as Occasion;
                  for (const season of SEASONS) {
                    for (const slot of OUTFIT_SLOTS) {
                      total += 1;
                      if ((gaps.coverage.matrix[occ]?.[season]?.[slot] ?? 0) > 0) filled += 1;
                    }
                  }
                  for (const slot of OUTFIT_SLOTS) {
                    const hasAnyInSlot = SEASONS.some(
                      (season) => (gaps.coverage.matrix[occ]?.[season]?.[slot] ?? 0) > 0
                    );
                    if (!hasAnyInSlot) uniqueMissingSlots.push(slot);
                  }
                } else {
                  const matchingItems = items.filter((item) => {
                    const hay = `${item.name} ${item.category} ${item.subCategory ?? ''} ${item.notes ?? ''}`.toLowerCase();
                    return hay.includes(cat);
                  });
                  total = 1;
                  filled = matchingItems.length > 0 ? 1 : 0;
                }

                const pct = total > 0 ? Math.round((filled / total) * 100) : 0;
                const isSelected = selectedOccasion === cat;
                const label = isBuiltIn
                  ? translateDynamic(lang, 'occasion', cat as Occasion)
                  : cat.charAt(0).toUpperCase() + cat.slice(1);
                const statusLabel =
                  pct >= 75
                    ? lang === 'en'
                      ? 'Ready'
                      : 'جاهز'
                    : pct >= 35
                      ? lang === 'ar-EG'
                        ? 'قربت تكمّل'
                        : lang === 'ar'
                          ? 'جيد'
                          : 'Getting there'
                      : lang === 'ar-EG'
                        ? 'ناقصك أساسيات'
                        : lang === 'ar'
                          ? 'ناقص أساسيات'
                          : 'Needs basics';
                const statusTone =
                  pct >= 75
                    ? 'text-[var(--accent-sage)] bg-[var(--accent-sage-soft)]'
                    : pct >= 35
                      ? 'text-[var(--accent-amber)] bg-[var(--accent-amber-soft)]'
                      : 'text-[var(--ink-secondary)] bg-[var(--bg-muted)]';

                return (
                  <div
                    key={cat}
                    className={cn(
                      'w-full rounded-2xl border p-3 text-start transition',
                      isSelected
                        ? 'border-[var(--ink-primary)] bg-[var(--bg-canvas)]'
                        : 'border-[var(--border-subtle)] bg-transparent hover:bg-[var(--bg-canvas)]/60'
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedOccasion(isSelected ? null : cat)}
                        className="flex flex-1 items-center justify-between gap-2 text-start"
                      >
                        <span className="text-[14px] font-semibold text-[var(--ink-primary)]">
                          {label}
                        </span>
                        <div className="flex items-center gap-2">
                          <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', statusTone)}>
                            {statusLabel}
                          </span>
                          <span className="tabular-nums text-[12px] font-semibold text-[var(--ink-secondary)]">
                            {pct}%
                          </span>
                        </div>
                      </button>
                      {editingCategories && (
                        <button
                          type="button"
                          onClick={() => toggleTrackedCategory(cat)}
                          aria-label={`Remove ${label}`}
                          className="ms-1 rounded-full p-1 text-[var(--ink-tertiary)] hover:bg-[var(--bg-muted)] hover:text-[var(--ink-primary)]"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--bg-muted)]">
                      <div
                        className={cn(
                          'h-full rounded-full transition-all',
                          pct >= 75
                            ? 'bg-[var(--accent-sage)]'
                            : pct >= 35
                              ? 'bg-[var(--accent-amber)]'
                              : 'bg-[var(--ink-tertiary)]'
                        )}
                        style={{ width: `${Math.max(pct, pct > 0 ? 6 : 0)}%` }}
                      />
                    </div>
                    {isSelected && isBuiltIn && uniqueMissingSlots.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-medium text-[var(--ink-tertiary)]">
                          {lang === 'ar-EG' ? 'اللي ناقصك:' : lang === 'ar' ? 'القطع الناقصة:' : 'Missing:'}
                        </span>
                        {uniqueMissingSlots.map((slot) => (
                          <span
                            key={slot}
                            className="rounded-full bg-[var(--bg-muted)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--ink-secondary)]"
                          >
                            {translateDynamic(lang, 'slot', slot)}
                          </span>
                        ))}
                      </div>
                    )}
                    {isSelected && isBuiltIn && uniqueMissingSlots.length === 0 && (
                      <p className="mt-2 text-[12px] font-medium text-[var(--accent-sage)]">
                        {t('insights.noHardGaps')}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Clean 4-tile Season Overview (replaces the old spreadsheet matrix) */}
          <div className="mt-4 border-t border-[var(--border-subtle)] pt-3.5">
            <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-tertiary)]">
              {lang === 'ar-EG' ? 'القطع حسب الموسم' : lang === 'ar' ? 'القطع حسب الموسم' : 'By season'}
            </p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {seasonCounts.map(({ season, count }) => (
                <div
                  key={season}
                  className="flex flex-col items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-3 py-2.5 text-center"
                >
                  <span className="tabular-nums text-[20px] font-bold leading-none text-[var(--ink-primary)]">
                    {count}
                  </span>
                  <span className="mt-1 text-[11px] font-medium text-[var(--ink-secondary)]">
                    {translateDynamic(lang, 'season', season)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
      </div>

      {/* Row 3: Color Balance & Cost-per-Wear Recharts side-by-side */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-stretch">
      {/* Color Balance (Recharts) */}
      {colorBalance && colorBalance.totalItems > 0 && (
        <div className="card-surface rounded-[28px] p-4 lg:col-span-5 lg:p-5">
          <h3 className="mb-3 text-[16px] font-semibold text-[var(--ink-primary)]">
            {t('insights.colorTitle')}
          </h3>

          <div className="flex items-center gap-4">
            <div className="h-[140px] w-[140px] shrink-0" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={pieData}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={42}
                    outerRadius={64}
                    paddingAngle={3}
                    strokeWidth={0}
                  >
                    {pieData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: tooltipBg,
                      border: `1px solid ${tooltipBorder}`,
                      borderRadius: 12,
                      fontSize: 12,
                      color: inkColor,
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>

            <div className="min-w-0 flex-1 space-y-2.5">
              <div className="flex items-center justify-between text-[13px]">
                <span className="flex items-center gap-2 text-[var(--ink-secondary)]">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: resolvedTheme === 'dark' ? '#A8A196' : '#57534E' }}
                  />
                  {t('insights.neutral')}
                </span>
                <span className="tabular-nums font-semibold text-[var(--ink-primary)]">
                  {Math.round(colorBalance.neutralRatio * 100)}%
                </span>
              </div>
              <div className="flex items-center justify-between text-[13px]">
                <span className="flex items-center gap-2 text-[var(--ink-secondary)]">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: resolvedTheme === 'dark' ? '#DF8A66' : '#C26D4A' }}
                  />
                  {t('insights.accent')}
                </span>
                <span className="tabular-nums font-semibold text-[var(--ink-primary)]">
                  {Math.round(colorBalance.accentRatio * 100)}%
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5 pt-1">
                {colorBalance.topColors.slice(0, 6).map((c) => (
                  <span
                    key={c.color}
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[11px]"
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full border border-black/15"
                      style={{ backgroundColor: getColorHex(c.color) }}
                    />
                    <span>{translateDynamic(lang, 'color', c.color)}</span>
                    <span className="tabular-nums text-[var(--ink-tertiary)]">{c.count}</span>
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Cost per Wear Chart & Rankings */}
      <div
        className={cn(
          'card-surface rounded-[28px] p-4 lg:p-5',
          colorBalance && colorBalance.totalItems > 0 ? 'lg:col-span-7' : 'lg:col-span-12'
        )}
      >
        <h3 className="mb-3 text-[16px] font-semibold text-[var(--ink-primary)]">
          {t('insights.cpwTitle')}
        </h3>

        {cpwChartData.length === 0 ? (
          <p className="rounded-2xl bg-[var(--bg-canvas)] px-4 py-5 text-center text-[13px] text-[var(--ink-secondary)]">
            {t('insights.cpwEmpty')}
          </p>
        ) : (
          <div className="space-y-4">
            <div className="h-[180px] w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={cpwChartData} margin={{ top: 6, right: 8, left: -18, bottom: 0 }}>
                  <XAxis
                    dataKey="name"
                    tick={{ fill: mutedInk, fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: mutedInk, fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: tooltipBg,
                      border: `1px solid ${tooltipBorder}`,
                      borderRadius: 12,
                      fontSize: 12,
                      color: inkColor,
                    }}
                  />
                  <Bar
                    dataKey="cpw"
                    fill={resolvedTheme === 'dark' ? '#5EA37B' : '#2F7351'}
                    radius={[8, 8, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {cpwBest.length > 0 && (
              <div className="space-y-2">
                <p className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--accent-sage)]">
                  <TrendingDown className="h-3.5 w-3.5" />
                  {t('insights.bestValue')}
                </p>
                {cpwBest.slice(0, 3).map((entry) => {
                  const full = itemMap.get(entry.itemId);
                  return (
                    <button
                      key={entry.itemId}
                      type="button"
                      onClick={() => full && openItem(full.id)}
                      className="flex w-full items-center gap-3 rounded-2xl bg-[var(--bg-canvas)] p-2 text-start transition active:scale-[0.98]"
                    >
                      {full && (
                        <GarmentVisual
                          item={full}
                          variant="thumb"
                          className="h-11 w-11 shrink-0 rounded-xl"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-semibold text-[var(--ink-primary)]">
                          {entry.name}
                        </p>
                        <p className="tabular-nums text-[11px] text-[var(--ink-secondary)]">
                          {entry.wearCount === 1
                            ? t('common.wearCountOne')
                            : t('common.wearsCount', { count: entry.wearCount })}
                        </p>
                      </div>
                      <span className="tabular-nums text-[13px] font-bold text-[var(--accent-sage)]">
                        {t('common.currency', { value: (entry.costPerWear ?? 0).toFixed(0) })}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {cpwHigh.length > 0 && (
              <div className="space-y-2">
                <p className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--accent-warm)]">
                  <TrendingUp className="h-3.5 w-3.5" />
                  {t('insights.unamortized')}
                </p>
                {cpwHigh.slice(0, 3).map((entry) => {
                  const full = itemMap.get(entry.itemId);
                  return (
                    <button
                      key={entry.itemId}
                      type="button"
                      onClick={() => full && openItem(full.id)}
                      className="flex w-full items-center gap-3 rounded-2xl bg-[var(--bg-canvas)] p-2 text-start transition active:scale-[0.98]"
                    >
                      {full && (
                        <GarmentVisual
                          item={full}
                          variant="thumb"
                          className="h-11 w-11 shrink-0 rounded-xl"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-semibold text-[var(--ink-primary)]">
                          {entry.name}
                        </p>
                        <p className="tabular-nums text-[11px] text-[var(--ink-secondary)]">
                          {entry.wearCount === 0
                            ? t('common.neverWorn')
                            : entry.wearCount === 1
                              ? t('common.wearCountOne')
                              : t('common.wearsCount', { count: entry.wearCount })}
                        </p>
                      </div>
                      <span className="tabular-nums text-[13px] font-bold text-[var(--accent-warm)]">
                        {t('common.currency', { value: (entry.costPerWear ?? 0).toFixed(0) })}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
            </div>
          </div>
        )}
      </div>
      </div>

      {/* Row 4: 90-Day Unworn Cleanout Alerts & Recent Wear History */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-stretch">
      {/* 90-Day Unworn Cleanout Alerts */}
      <div className="card-surface rounded-[28px] p-4 lg:col-span-6 lg:p-5">
        <div className="mb-3">
          <h3 className="flex items-center gap-1.5 text-[16px] font-semibold text-[var(--ink-primary)]">
            <AlertCircle className="h-4 w-4 text-[var(--accent-amber)]" />
            <span>{t('insights.unwornTitle')}</span>
          </h3>
          <p className="text-[12px] text-[var(--ink-secondary)]">
            {t('insights.unwornSubtitle', { days: gaps?.staleThresholdDays ?? 90 })}
          </p>
        </div>

        {unwornAlerts.length === 0 ? (
          <p className="rounded-2xl bg-[var(--accent-sage-soft)] px-4 py-4 text-center text-[13px] font-medium text-[var(--accent-sage)]">
            {t('insights.unwornEmpty')}
          </p>
        ) : (
          <div className="space-y-2">
            {unwornAlerts.slice(0, 6).map((alert) => {
              const full = itemMap.get(alert.itemId);
              return (
                <button
                  key={alert.itemId}
                  type="button"
                  onClick={() => full && openItem(full.id)}
                  className="flex w-full items-center gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 text-start transition active:scale-[0.98]"
                >
                  {full && (
                    <GarmentVisual
                      item={full}
                      variant="thumb"
                      className="h-11 w-11 shrink-0 rounded-xl"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-semibold text-[var(--ink-primary)]">
                      {alert.name}
                    </p>
                    <p className="text-[11px] text-[var(--ink-secondary)]">
                      {translateDynamic(lang, 'cat', alert.category)}
                    </p>
                  </div>
                  <span className="tabular-nums shrink-0 rounded-full bg-[var(--accent-amber-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-amber)]">
                    {alert.daysSinceLastWorn === null
                      ? t('common.neverWorn')
                      : t('common.daysAgo', { days: alert.daysSinceLastWorn })}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Recent Wear Calendar Strip & History */}
      <div className="card-surface rounded-[28px] p-4 lg:col-span-6 lg:p-5">
        <div className="mb-3">
          <h3 className="flex items-center gap-1.5 text-[16px] font-semibold text-[var(--ink-primary)]">
            <CalendarDays className="h-4 w-4 text-[var(--ink-secondary)]" />
            <span>{t('insights.wearCalendarTitle')}</span>
          </h3>
          <p className="text-[12px] text-[var(--ink-secondary)]">
            {t('insights.wearCalendarSubtitle', {
              logs: wearStats?.weeklySummary.logCount ?? 0,
              items: wearStats?.weeklySummary.distinctItems ?? 0,
            })}
          </p>
        </div>

        <div className="grid grid-cols-7 gap-1.5">
          {recentDays.map((day) => (
            <div
              key={day.key}
              className={cn(
                'flex flex-col items-center justify-center rounded-xl py-2 text-[11px]',
                day.count > 0
                  ? 'bg-[var(--accent-primary)] text-[var(--accent-ink)]'
                  : day.isToday
                    ? 'border border-[var(--ink-primary)] bg-[var(--bg-canvas)] text-[var(--ink-primary)]'
                    : 'bg-[var(--bg-muted)] text-[var(--ink-secondary)]'
              )}
            >
              <span className="text-[10px] opacity-75">{day.weekday}</span>
              <span className="tabular-nums font-semibold">{day.dayNum}</span>
            </div>
          ))}
        </div>

        {wearLogs.length === 0 ? (
          <p className="mt-4 text-center text-[12px] text-[var(--ink-secondary)]">
            {t('insights.noWearLogs')}
          </p>
        ) : (
          <div className="mt-4 space-y-2 border-t border-[var(--border-subtle)] pt-3">
            {wearLogs.slice(0, 5).map((log) => (
              <div
                key={log.id}
                className="flex items-center justify-between gap-2 rounded-2xl bg-[var(--bg-canvas)] px-3 py-2"
              >
                <span className="tabular-nums shrink-0 text-[12px] font-medium text-[var(--ink-secondary)]">
                  {log.wornOn}
                </span>
                <div className="flex items-center gap-1 overflow-hidden">
                  {log.itemIds.slice(0, 4).map((id) => {
                    const item = itemMap.get(id);
                    if (!item) return null;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => openItem(id)}
                        className="h-8 w-8 shrink-0 overflow-hidden rounded-lg"
                        title={item.name}
                      >
                        <GarmentVisual item={item} variant="thumb" className="h-full w-full rounded-lg" />
                      </button>
                    );
                  })}
                  {log.itemIds.length > 4 && (
                    <span className="tabular-nums text-[11px] font-medium text-[var(--ink-tertiary)]">
                      +{log.itemIds.length - 4}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      </div>
    </section>
  );
}
