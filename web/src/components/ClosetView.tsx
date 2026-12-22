import { forwardRef, useMemo, useState, type ComponentPropsWithoutRef } from 'react';
import { VirtuosoGrid } from 'react-virtuoso';
import { Archive, Camera, Plus, Search, X } from 'lucide-react';
import { GarmentVisual } from './GarmentVisual';
import { ItemInspectorPanel } from './ItemDetailSheet';
import { useIsDesktop } from '../hooks/useIsDesktop';
import { cn } from '../lib/cn';
import { getColorHex, getSlotOfCategory, SEASONS } from '../lib/constants';
import { translateDynamic } from '../lib/i18n';
import { useUiStore } from '../store/useUiStore';
import { useWardrobeStore } from '../store/useWardrobeStore';
import type { OutfitSlot } from '../lib/types';

type SlotFilter = 'all' | OutfitSlot;

const GridList = forwardRef<HTMLDivElement, ComponentPropsWithoutRef<'div'>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn('grid gap-3 px-4 pb-28 lg:gap-4 lg:px-0 lg:pb-10', className)}
      {...props}
    />
  )
);
GridList.displayName = 'GridList';

export function ClosetView() {
  const isDesktop = useIsDesktop();
  const { lang, selectedItemId, openItem, setSnapOpen, t } = useUiStore();
  const { items, archivedItems, wearLogs } = useWardrobeStore();

  const [query, setQuery] = useState('');
  const [slotFilter, setSlotFilter] = useState<SlotFilter>('all');
  const [seasonFilter, setSeasonFilter] = useState<string>('all');
  const [dirtyOnly, setDirtyOnly] = useState(false);
  const [showArchived, setShowArchived] = useState(false);

  const selectedItem = useMemo(() => {
    if (selectedItemId === null) return null;
    return (
      items.find((i) => i.id === selectedItemId) ??
      archivedItems.find((i) => i.id === selectedItemId) ??
      null
    );
  }, [selectedItemId, items, archivedItems]);

  const wearCounts = useMemo(() => {
    const map = new Map<number, number>();
    for (const log of wearLogs) {
      for (const id of log.itemIds) {
        map.set(id, (map.get(id) ?? 0) + 1);
      }
    }
    return map;
  }, [wearLogs]);

  const sourceList = showArchived ? archivedItems : items;
  const dirtyCount = useMemo(
    () => sourceList.filter((item) => item.status === 'dirty').length,
    [sourceList]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sourceList.filter((item) => {
      if (dirtyOnly && item.status !== 'dirty') {
        return false;
      }
      if (slotFilter !== 'all' && getSlotOfCategory(item.category) !== slotFilter) {
        return false;
      }
      if (seasonFilter !== 'all') {
        const s = item.season.trim().toLowerCase();
        if (s !== seasonFilter && s !== 'all season' && s !== 'all seasons' && s !== 'all') {
          return false;
        }
      }
      if (q) {
        const haystack = [
          item.name,
          item.category,
          item.subCategory ?? '',
          item.brand ?? '',
          item.color,
          item.fabric,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [sourceList, dirtyOnly, slotFilter, seasonFilter, query]);

  const filterPills: Array<{ id: SlotFilter; label: string }> = [
    { id: 'all', label: t('common.all') },
    { id: 'top', label: t('closet.filterTops') },
    { id: 'bottom', label: t('closet.filterBottoms') },
    { id: 'outerwear', label: t('closet.filterOuterwear') },
    { id: 'shoes', label: t('closet.filterShoes') },
    { id: 'accessory', label: t('closet.filterAccessories') },
    { id: 'full', label: t('closet.filterFull') },
  ];

  const hasActiveFilters =
    query.trim().length > 0 || slotFilter !== 'all' || seasonFilter !== 'all' || dirtyOnly;
  const inspectorOpen = isDesktop && selectedItem !== null;

  const gridColsClass = inspectorOpen
    ? 'grid-cols-[repeat(auto-fill,minmax(160px,1fr))] xl:grid-cols-[repeat(auto-fill,minmax(184px,1fr))]'
    : 'grid-cols-[repeat(auto-fill,minmax(152px,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(168px,1fr))] lg:grid-cols-[repeat(auto-fill,minmax(188px,1fr))]';

  return (
    <section className="mx-auto flex max-w-lg flex-col pt-3 md:max-w-none md:px-5 lg:max-w-[1600px] lg:px-6 lg:pt-0 xl:px-8">
      {/* Sticky top filter & search toolbar — zero inline creation forms */}
      <div className="space-y-2.5 px-4 pb-3 lg:sticky lg:top-0 lg:z-20 lg:-mx-6 lg:space-y-3 lg:border-b lg:border-[var(--border-subtle)] lg:bg-[var(--bg-canvas)]/92 lg:px-6 lg:pb-3.5 lg:pt-5 lg:backdrop-blur-xl xl:-mx-8 xl:px-8">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between lg:gap-4">
          {/* Desktop heading */}
          <div className="hidden items-baseline gap-3 lg:flex">
            <h1 className="text-[26px] font-bold tracking-tight text-[var(--ink-primary)]">
              {t('closet.title')}
            </h1>
            <span className="tabular-nums rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-[12px] font-semibold text-[var(--ink-secondary)]">
              {filtered.length === 1
                ? t('common.itemCountOne')
                : t('common.itemsCount', { count: filtered.length })}
            </span>
          </div>

          <div className="flex flex-1 items-center gap-2 lg:max-w-xl lg:justify-end">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-tertiary)]" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('closet.searchPlaceholder')}
                className="w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-2.5 pe-9 ps-10 text-[14px] outline-none transition focus:border-[var(--ink-primary)]"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label={t('common.clear')}
                  className="absolute end-3 top-1/2 -translate-y-1/2 text-[var(--ink-tertiary)]"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            {archivedItems.length > 0 && (
              <button
                type="button"
                onClick={() => setShowArchived((v) => !v)}
                aria-pressed={showArchived}
                className={cn(
                  'inline-flex h-[42px] shrink-0 items-center gap-1.5 rounded-2xl border px-3 text-[12px] font-semibold transition',
                  showArchived
                    ? 'border-[var(--ink-primary)] bg-[var(--accent-primary)] text-[var(--accent-ink)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)]'
                )}
              >
                <Archive className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">
                  {showArchived ? t('closet.showArchived') : t('closet.hideArchived')}
                </span>
                <span className="tabular-nums">{archivedItems.length}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setSnapOpen(true)}
              className="hidden h-[42px] shrink-0 items-center gap-1.5 rounded-2xl bg-[var(--accent-primary)] px-3.5 text-[12px] font-semibold text-[var(--accent-ink)] transition hover:opacity-95 active:scale-95 lg:inline-flex"
            >
              <Plus className="h-4 w-4" />
              <span>{t('nav.snap')}</span>
            </button>
          </div>
        </div>

        {/* Category chips + season pills row */}
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between lg:gap-4">
          {/* Slot pills */}
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {filterPills.map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setSlotFilter(pill.id)}
                className={cn(
                  'min-h-[38px] shrink-0 rounded-full border px-3.5 py-2 text-[12px] font-semibold transition active:scale-95',
                  slotFilter === pill.id
                    ? 'border-[var(--ink-primary)] bg-[var(--accent-primary)] text-[var(--accent-ink)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)]'
                )}
              >
                {pill.label}
              </button>
            ))}
          </div>

          {/* Season pills + mobile count */}
          <div className="flex items-center justify-between gap-2 lg:justify-end">
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
              {(dirtyCount > 0 || dirtyOnly) && (
                <button
                  type="button"
                  onClick={() => setDirtyOnly((v) => !v)}
                  aria-pressed={dirtyOnly}
                  className={cn(
                    'min-h-[34px] shrink-0 rounded-full border px-3 py-1.5 text-[12px] font-semibold transition active:scale-95',
                    dirtyOnly
                      ? 'border-[var(--accent-warm)] bg-[var(--accent-warm)] text-white'
                      : 'border-[var(--accent-warm)]/35 bg-[var(--accent-warm-soft)] text-[var(--accent-warm)]'
                  )}
                >
                  {t('closet.filterDirty')} ({dirtyCount})
                </button>
              )}
              {SEASONS.map((season) => (
                <button
                  key={season}
                  type="button"
                  onClick={() => setSeasonFilter(seasonFilter === season ? 'all' : season)}
                  className={cn(
                    'min-h-[34px] shrink-0 rounded-full border px-3 py-1.5 text-[12px] font-medium transition active:scale-95',
                    seasonFilter === season
                      ? 'border-[var(--accent-warm)] bg-[var(--accent-warm-soft)] text-[var(--accent-warm)]'
                      : 'border-transparent bg-[var(--bg-muted)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                  )}
                >
                  {translateDynamic(lang, 'season', season)}
                </button>
              ))}
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setSlotFilter('all');
                    setSeasonFilter('all');
                    setDirtyOnly(false);
                  }}
                  className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-[12px] font-semibold text-[var(--ink-primary)] transition hover:border-[var(--border-strong)] active:scale-95"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>{t('closet.resetFilters')}</span>
                </button>
              )}
            </div>
            <span className="tabular-nums shrink-0 text-[11px] font-medium text-[var(--ink-tertiary)] lg:hidden">
              {filtered.length === 1
                ? t('common.itemCountOne')
                : t('common.itemsCount', { count: filtered.length })}
            </span>
          </div>
        </div>
      </div>

      {/* Main Content + Docked Desktop Split-Pane Inspector */}
      <div className="lg:flex lg:items-start lg:gap-6 lg:pt-5">
        <div className="min-w-0 flex-1">
          {/* Empty states */}
          {sourceList.length === 0 ? (
            <div className="px-4 py-12 lg:px-0">
              <div className="studio-frame flex flex-col items-center rounded-[28px] px-6 py-12 text-center lg:py-20">
                <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-[var(--bg-muted)] text-[var(--ink-primary)]">
                  <Camera className="h-6 w-6" />
                </div>
                <h2 className="text-[18px] font-semibold text-[var(--ink-primary)]">
                  {t('closet.emptyTitle')}
                </h2>
                <p className="mt-1.5 max-w-xs text-[13px] leading-relaxed text-[var(--ink-secondary)]">
                  {t('closet.emptyDesc')}
                </p>
                <button
                  type="button"
                  onClick={() => setSnapOpen(true)}
                  className="mt-5 inline-flex items-center gap-2 rounded-full bg-[var(--accent-primary)] px-5 py-2.5 text-[13px] font-semibold text-[var(--accent-ink)]"
                >
                  <Camera className="h-4 w-4" />
                  <span>{t('studio.emptyHeroCta')}</span>
                </button>
              </div>
            </div>
          ) : filtered.length === 0 ? (
            <div className="px-4 py-12 text-center lg:px-0">
              <p className="text-[16px] font-semibold text-[var(--ink-primary)]">
                {t('closet.noMatchesTitle')}
              </p>
              <p className="mt-1 text-[13px] text-[var(--ink-secondary)]">
                {t('closet.noMatchesDesc')}
              </p>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setSlotFilter('all');
                    setSeasonFilter('all');
                    setDirtyOnly(false);
                  }}
                  className="mt-4 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2 text-[13px] font-semibold"
                >
                  {t('closet.resetFilters')}
                </button>
              )}
            </div>
          ) : (
            <VirtuosoGrid
              useWindowScroll
              data={filtered}
              overscan={300}
              components={{ List: GridList }}
              listClassName={gridColsClass}
              itemContent={(_index, item) => {
                const wears = wearCounts.get(item.id) ?? 0;
                const isSelected = inspectorOpen && selectedItem?.id === item.id;
                return (
                  <button
                    type="button"
                    onClick={() => openItem(isSelected ? null : item.id)}
                    aria-pressed={isDesktop ? isSelected : undefined}
                    className={cn(
                      'group flex flex-col rounded-[24px] p-1 text-start outline-none transition active:scale-[0.98]',
                      isSelected
                        ? 'bg-[var(--bg-surface)] ring-2 ring-[var(--ink-primary)] shadow-[var(--shadow-card)]'
                        : 'hover:bg-[var(--bg-surface)]/70'
                    )}
                  >
                    <div className="relative w-full">
                      <GarmentVisual
                        item={item}
                        variant="thumb"
                        className="aspect-[4/5] w-full rounded-[20px] transition duration-200 group-hover:scale-[1.01]"
                      />
                      {wears > 0 && (
                        <span className="tabular-nums absolute bottom-2 start-2 rounded-full bg-[var(--bg-elevated)] px-2 py-0.5 text-[10px] font-semibold text-[var(--ink-primary)] backdrop-blur-md">
                          {wears}×
                        </span>
                      )}
                      {item.photoStatus === 'processing' && (
                        <span className="absolute start-2 top-2 rounded-full bg-[var(--accent-warm)] px-2 py-0.5 text-[10px] font-semibold text-white">
                          {t('closet.processingBadge')}
                        </span>
                      )}
                      {item.photoStatus === 'failed' && (
                        <span className="absolute start-2 top-2 rounded-full bg-[var(--accent-danger)] px-2 py-0.5 text-[10px] font-semibold text-white">
                          {t('closet.photoFailed')}
                        </span>
                      )}
                      {item.status === 'dirty' && (
                        <span className="absolute end-2 top-2 rounded-full bg-[var(--accent-warm)] px-2 py-0.5 text-[10px] font-semibold text-white shadow-sm">
                          {t('closet.dirtyBadge')}
                        </span>
                      )}
                    </div>
                    <div className="mt-2 px-1 pb-1">
                      <p className="truncate text-[13px] font-semibold text-[var(--ink-primary)]">
                        {item.name}
                      </p>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[var(--ink-secondary)]">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full border border-black/15"
                          style={{ backgroundColor: getColorHex(item.color) }}
                        />
                        <span className="truncate">
                          {item.brand || translateDynamic(lang, 'cat', item.category)}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              }}
            />
          )}
        </div>

        {/* Desktop Split-Pane Item Inspector (end-side, mirrors in RTL) */}
        {inspectorOpen && selectedItem && (
          <aside
            aria-label={t('closet.inspectorTitle')}
            className="hidden lg:sticky lg:top-[132px] lg:flex lg:max-h-[calc(100dvh-148px)] lg:w-[356px] lg:shrink-0 lg:flex-col lg:overflow-hidden lg:rounded-[28px] lg:border lg:border-[var(--border-subtle)] lg:bg-[var(--bg-surface)] lg:shadow-[var(--shadow-card)] xl:w-[396px]"
          >
            <ItemInspectorPanel
              item={selectedItem}
              onClose={() => openItem(null)}
              variant="panel"
            />
          </aside>
        )}
      </div>
    </section>
  );
}
