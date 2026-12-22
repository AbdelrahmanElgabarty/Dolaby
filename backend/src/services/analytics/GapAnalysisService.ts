import { Clock } from '../../domain/Clock';
import { Item } from '../../domain/entities/Item';
import { WearLog } from '../../domain/entities/WearLog';
import { ItemStatus } from '../../domain/enums/ItemStatus';
import { Occasion } from '../../domain/enums/Occasion';
import { Season } from '../../domain/enums/Season';
import { ItemFilter } from '../../repositories/interfaces/IItemRepository';
import { buildCandidates, groupBySlot, ItemsBySlot } from '../outfits/candidates';
import { MatchingEngine, RankedOutfit } from '../outfits/matching/MatchingEngine';
import {
  categoryFitsOccasion,
  isNeutralColor,
  itemFitsSeason,
  normalizeCategory,
  normalizeColor,
  OutfitSlot,
  slotOf,
} from '../outfits/matching/matchingTables';
import { addDays, toDateKey } from '../wearlog/dates';
import { STALE_AFTER_DAYS } from '../wearlog/WearLogService';

export interface IAnalyticsItemReader {
  listItems(userId: number, filter?: ItemFilter): Promise<Item[]>;
}

export interface IAnalyticsWearLogReader {
  listLogs(userId: number): Promise<WearLog[]>;
}

export const OUTFIT_SLOTS: readonly OutfitSlot[] = [
  'top',
  'bottom',
  'full',
  'outerwear',
  'shoes',
  'accessory',
];

const OCCASIONS: readonly Occasion[] = Object.values(Occasion);
const SEASONS: readonly Season[] = Object.values(Season);
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const MAX_CONTEXT_COMBINATIONS = 400;
const DEFAULT_UNLOCK_LIMIT = 8;
const TOP_OWNERSHIP_LIMIT = 5;

export type GapPriority = 'high' | 'medium' | 'low';

export interface HardGap {
  occasion: Occasion;
  season: Season;
  slot: OutfitSlot;
  priority: GapPriority;
  reasonKey: 'gap.missing_slot';
  reasonParams: {
    occasion: Occasion;
    season: Season;
    slot: OutfitSlot;
  };
  label: string;
}

export type CoverageMatrix = Record<Occasion, Record<Season, Record<OutfitSlot, number>>>;

export interface CoverageReport {
  occasions: readonly Occasion[];
  seasons: readonly Season[];
  slots: readonly OutfitSlot[];
  totalCells: number;
  filledCells: number;
  coveragePercent: number;
  matrix: CoverageMatrix;
  hardGaps: HardGap[];
}

export interface OutfitUnlockRecommendation {
  id: string;
  slot: OutfitSlot;
  category: string;
  color: string;
  season: string;
  occasion: Occasion;
  unlockedCount: number;
  unlockedByOccasion: Partial<Record<Occasion, number>>;
  sampleOccasions: Occasion[];
  reasonKey: 'unlock.adds_outfits';
  reasonParams: {
    category: string;
    color: string;
    season: string;
    occasion: Occasion;
    unlockedCount: number;
  };
  label: string;
}

export interface OutfitUnlockReport {
  baselineOutfitCount: number;
  recommendations: OutfitUnlockRecommendation[];
}

export interface WardrobeSummary {
  totalActiveItems: number;
  archivedItems: number;
  totalWardrobeValue: number;
  averageCostPerWear: number | null;
}

export interface ItemCostPerWear {
  itemId: number;
  name: string;
  category: string;
  slot: OutfitSlot | null;
  color: string;
  season: string;
  wearCount: number;
  purchasePrice: number | null;
  costPerWear: number | null;
  lastWornOn: string | null;
}

export interface UnwornAlert {
  itemId: number;
  name: string;
  category: string;
  slot: OutfitSlot | null;
  color: string;
  season: string;
  wearCount: number;
  lastWornOn: string | null;
  daysSinceLastWorn: number | null;
  purchasePrice: number | null;
  reasonKey: 'unworn.never_worn' | 'unworn.stale_days';
  reasonParams: {
    days?: number;
    lastWornOn?: string | null;
  };
  label: string;
}

export interface ColorCount {
  color: string;
  count: number;
  ratio: number;
  isNeutral: boolean;
}

export interface ColorBalance {
  totalItems: number;
  neutralCount: number;
  accentCount: number;
  neutralRatio: number;
  accentRatio: number;
  topColors: ColorCount[];
}

export interface OwnershipReport {
  summary: WardrobeSummary;
  costPerWear: {
    items: ItemCostPerWear[];
    bestValue: ItemCostPerWear[];
    highestUnamortized: ItemCostPerWear[];
  };
  unwornAlerts: UnwornAlert[];
  colorBalance: ColorBalance;
}

export interface GapAnalysisReport {
  generatedAt: string;
  asOfDate: string;
  staleThresholdDays: number;
  coverage: CoverageReport;
  outfitUnlocks: OutfitUnlockReport;
  ownership: OwnershipReport;
}

interface VirtualArchetype {
  id: string;
  slot: OutfitSlot;
  category: string;
  color: string;
  season: string;
  fabric: string;
}

const VIRTUAL_ARCHETYPES: readonly VirtualArchetype[] = [
  { id: 'white_shirt', slot: 'top', category: 'shirt', color: 'white', season: 'All Season', fabric: 'cotton' },
  { id: 'black_tshirt', slot: 'top', category: 't shirt', color: 'black', season: 'All Season', fabric: 'cotton' },
  { id: 'navy_sweater', slot: 'top', category: 'sweater', color: 'navy', season: 'winter', fabric: 'wool' },
  { id: 'grey_hoodie', slot: 'top', category: 'hoodie', color: 'grey', season: 'autumn', fabric: 'cotton' },
  { id: 'beige_chinos', slot: 'bottom', category: 'chinos', color: 'beige', season: 'All Season', fabric: 'cotton' },
  { id: 'black_trousers', slot: 'bottom', category: 'trousers', color: 'black', season: 'All Season', fabric: 'wool' },
  { id: 'navy_jeans', slot: 'bottom', category: 'jeans', color: 'navy', season: 'All Season', fabric: 'denim' },
  { id: 'black_shorts', slot: 'bottom', category: 'shorts', color: 'black', season: 'summer', fabric: 'polyester' },
  { id: 'black_suit', slot: 'full', category: 'suit', color: 'black', season: 'All Season', fabric: 'wool' },
  { id: 'navy_blazer', slot: 'outerwear', category: 'blazer', color: 'navy', season: 'All Season', fabric: 'wool' },
  { id: 'black_coat', slot: 'outerwear', category: 'coat', color: 'black', season: 'winter', fabric: 'wool' },
  { id: 'grey_jacket', slot: 'outerwear', category: 'jacket', color: 'grey', season: 'autumn', fabric: 'polyester' },
  { id: 'white_sneakers', slot: 'shoes', category: 'sneakers', color: 'white', season: 'All Season', fabric: 'leather' },
  { id: 'black_dress_shoes', slot: 'shoes', category: 'dress shoes', color: 'black', season: 'All Season', fabric: 'leather' },
  { id: 'brown_loafers', slot: 'shoes', category: 'loafers', color: 'brown', season: 'All Season', fabric: 'leather' },
  { id: 'black_accessory', slot: 'accessory', category: 'accessory', color: 'black', season: 'All Season', fabric: 'leather' },
];

interface UsageStats {
  count: number;
  lastWornOn: string | null;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function daysBetween(fromDateKey: string, toDateKeyValue: string): number {
  const from = Date.parse(`${fromDateKey}T00:00:00Z`);
  const to = Date.parse(`${toDateKeyValue}T00:00:00Z`);
  return Math.floor((to - from) / MS_PER_DAY);
}

function gapPriority(slot: OutfitSlot): GapPriority {
  if (slot === 'top' || slot === 'bottom' || slot === 'shoes') return 'high';
  if (slot === 'outerwear') return 'medium';
  return 'low';
}

function isFullMatch(outfit: RankedOutfit): boolean {
  return outfit.breakdown.every((rule) => rule.score === 100);
}

function outfitKey(items: Item[]): string {
  return items
    .map((item) => item.id)
    .sort((a, b) => a - b)
    .join(',');
}

function combinationCount(slots: ItemsBySlot): number {
  const baseCount = slots.top.length * slots.bottom.length + slots.full.length;
  return (
    Math.max(1, baseCount) *
    (slots.shoes.length + 1) *
    (slots.outerwear.length + 1) *
    (slots.accessory.length + 1)
  );
}

// Preserves exact counts for normal closets; trims only the largest slot if combinations exceed the cap.
function boundSlots(slots: ItemsBySlot): ItemsBySlot {
  const bounded: ItemsBySlot = {
    top: [...slots.top],
    bottom: [...slots.bottom],
    full: [...slots.full],
    outerwear: [...slots.outerwear],
    shoes: [...slots.shoes],
    accessory: [...slots.accessory],
  };

  while (combinationCount(bounded) > MAX_CONTEXT_COMBINATIONS) {
    let largestSlot: OutfitSlot | null = null;
    let largestLen = 0;
    for (const slot of OUTFIT_SLOTS) {
      if (bounded[slot].length > largestLen && bounded[slot].length > 1) {
        largestLen = bounded[slot].length;
        largestSlot = slot;
      }
    }
    if (!largestSlot) break;
    bounded[largestSlot].pop();
  }

  return bounded;
}

function countUsage(logs: WearLog[]): Map<number, UsageStats> {
  return logs
    .flatMap((log) => log.itemIds.map((itemId) => ({ itemId, wornOn: log.wornOn })))
    .reduce((usage, { itemId, wornOn }) => {
      const current = usage.get(itemId) ?? { count: 0, lastWornOn: null };
      usage.set(itemId, {
        count: current.count + 1,
        lastWornOn: current.lastWornOn === null || wornOn > current.lastWornOn ? wornOn : current.lastWornOn,
      });
      return usage;
    }, new Map<number, UsageStats>());
}

function capitalize(text: string): string {
  return text.length === 0 ? text : text[0].toUpperCase() + text.slice(1);
}

function hasEquivalentItem(activeItems: Item[], archetype: VirtualArchetype): boolean {
  const targetCategory = normalizeCategory(archetype.category);
  const targetColor = normalizeColor(archetype.color);
  const targetSeason = archetype.season.trim().toLowerCase();

  return activeItems.some((item) => {
    if (normalizeCategory(item.category) !== targetCategory) return false;
    if (normalizeColor(item.color) !== targetColor) return false;
    const itemSeason = item.season.trim().toLowerCase();
    if (itemSeason === 'all season' || itemSeason === 'all' || itemSeason === 'all seasons') {
      return true;
    }
    return itemSeason === targetSeason;
  });
}

function toVirtualItem(archetype: VirtualArchetype, index: number, now: Date): Item {
  return {
    id: -(index + 1),
    userId: 0,
    name: `${capitalize(archetype.color)} ${archetype.category}`,
    category: archetype.category,
    color: archetype.color,
    season: archetype.season,
    fabric: archetype.fabric,
    status: ItemStatus.CLEAN,
    isArchived: false,
    createdAt: now,
  };
}

export class GapAnalysisService {
  constructor(
    private readonly items: IAnalyticsItemReader,
    private readonly wearLogs: IAnalyticsWearLogReader,
    private readonly engine: MatchingEngine,
    private readonly clock: Clock
  ) {}

  async analyze(userId: number): Promise<GapAnalysisReport> {
    const [allItems, logs] = await Promise.all([
      this.items.listItems(userId, { includeArchived: true }),
      this.wearLogs.listLogs(userId),
    ]);

    const now = this.clock.now();
    const asOfDate = toDateKey(now);
    const activeItems = allItems.filter((item) => !item.isArchived);
    const archivedCount = allItems.length - activeItems.length;
    const usage = countUsage(logs);

    return {
      generatedAt: now.toISOString(),
      asOfDate,
      staleThresholdDays: STALE_AFTER_DAYS,
      coverage: this.buildCoverage(activeItems),
      outfitUnlocks: this.simulateOutfitUnlocks(activeItems, now),
      ownership: this.buildOwnership(activeItems, archivedCount, usage, asOfDate),
    };
  }

  private buildCoverage(activeItems: Item[]): CoverageReport {
    const matrix = {} as CoverageMatrix;
    const hardGaps: HardGap[] = [];
    let totalCells = 0;
    let filledCells = 0;

    for (const occasion of OCCASIONS) {
      matrix[occasion] = {} as Record<Season, Record<OutfitSlot, number>>;
      for (const season of SEASONS) {
        matrix[occasion][season] = {} as Record<OutfitSlot, number>;
        for (const slot of OUTFIT_SLOTS) {
          const count = activeItems.filter(
            (item) =>
              slotOf(item.category) === slot &&
              categoryFitsOccasion(item.category, occasion) &&
              itemFitsSeason(item.season, season)
          ).length;

          matrix[occasion][season][slot] = count;
          totalCells += 1;
          if (count > 0) {
            filledCells += 1;
          } else {
            hardGaps.push({
              occasion,
              season,
              slot,
              priority: gapPriority(slot),
              reasonKey: 'gap.missing_slot',
              reasonParams: { occasion, season, slot },
              label: `0 ${season} ${occasion} ${slot}`,
            });
          }
        }
      }
    }

    return {
      occasions: OCCASIONS,
      seasons: SEASONS,
      slots: OUTFIT_SLOTS,
      totalCells,
      filledCells,
      coveragePercent: totalCells === 0 ? 0 : round2((filledCells / totalCells) * 100),
      matrix,
      hardGaps,
    };
  }

  private simulateOutfitUnlocks(activeItems: Item[], now: Date): OutfitUnlockReport {
    // Precompute bounded matching slot pools and baseline valid outfit set per (occasion, season).
    const contextPools = new Map<string, { occasion: Occasion; season: Season; slots: ItemsBySlot }>();
    const baselineKeys = new Set<string>();

    for (const occasion of OCCASIONS) {
      for (const season of SEASONS) {
        const eligible = activeItems.filter(
          (item) =>
            slotOf(item.category) !== undefined &&
            categoryFitsOccasion(item.category, occasion) &&
            itemFitsSeason(item.season, season)
        );
        const slots = boundSlots(groupBySlot(eligible));
        contextPools.set(`${occasion}:${season}`, { occasion, season, slots });

        const candidates = buildCandidates(slots);
        if (candidates.length === 0) continue;
        for (const ranked of this.engine.rank(candidates, { occasion, season })) {
          if (isFullMatch(ranked)) {
            baselineKeys.add(outfitKey(ranked.items));
          }
        }
      }
    }

    const recommendations: OutfitUnlockRecommendation[] = [];

    for (let idx = 0; idx < VIRTUAL_ARCHETYPES.length; idx += 1) {
      const archetype = VIRTUAL_ARCHETYPES[idx];
      if (hasEquivalentItem(activeItems, archetype)) continue;

      const virtualItem = toVirtualItem(archetype, idx, now);
      const unlockedKeys = new Set<string>();
      const byOccasion = new Map<Occasion, Set<string>>();

      for (const { occasion, season, slots } of contextPools.values()) {
        if (!categoryFitsOccasion(archetype.category, occasion)) continue;
        if (!itemFitsSeason(archetype.season, season)) continue;

        const withVirtual: ItemsBySlot = {
          ...slots,
          [archetype.slot]: [virtualItem],
        };
        const candidatesWithVirtual = buildCandidates(withVirtual).filter((candidate) =>
          candidate.includes(virtualItem)
        );
        if (candidatesWithVirtual.length === 0) continue;

        for (const ranked of this.engine.rank(candidatesWithVirtual, { occasion, season })) {
          if (!isFullMatch(ranked)) continue;
          const key = outfitKey(ranked.items);
          if (baselineKeys.has(key)) continue;
          unlockedKeys.add(key);
          let set = byOccasion.get(occasion);
          if (!set) {
            set = new Set<string>();
            byOccasion.set(occasion, set);
          }
          set.add(key);
        }
      }

      const unlockedCount = unlockedKeys.size;
      if (unlockedCount === 0) continue;

      const sampleOccasions = OCCASIONS.filter((occ) => (byOccasion.get(occ)?.size ?? 0) > 0).sort(
        (a, b) => (byOccasion.get(b)?.size ?? 0) - (byOccasion.get(a)?.size ?? 0)
      );
      const unlockedByOccasion: Partial<Record<Occasion, number>> = {};
      for (const occ of sampleOccasions) {
        unlockedByOccasion[occ] = byOccasion.get(occ)?.size ?? 0;
      }
      const primaryOccasion = sampleOccasions[0];
      const noun = unlockedCount === 1 ? 'outfit' : 'outfits';

      recommendations.push({
        id: archetype.id,
        slot: archetype.slot,
        category: archetype.category,
        color: archetype.color,
        season: archetype.season,
        occasion: primaryOccasion,
        unlockedCount,
        unlockedByOccasion,
        sampleOccasions,
        reasonKey: 'unlock.adds_outfits',
        reasonParams: {
          category: archetype.category,
          color: archetype.color,
          season: archetype.season,
          occasion: primaryOccasion,
          unlockedCount,
        },
        label: `${capitalize(archetype.color)} ${archetype.category} (${archetype.season}) unlocks +${unlockedCount} ${noun} for ${sampleOccasions.join(', ')}`,
      });
    }

    recommendations.sort(
      (a, b) => b.unlockedCount - a.unlockedCount || b.sampleOccasions.length - a.sampleOccasions.length
    );

    return {
      baselineOutfitCount: baselineKeys.size,
      recommendations: recommendations.slice(0, DEFAULT_UNLOCK_LIMIT),
    };
  }

  private buildOwnership(
    activeItems: Item[],
    archivedItems: number,
    usage: Map<number, UsageStats>,
    asOfDate: string
  ): OwnershipReport {
    const costItems: ItemCostPerWear[] = activeItems.map((item) => {
      const stats = usage.get(item.id) ?? { count: 0, lastWornOn: null };
      const purchasePrice =
        item.purchasePrice !== undefined && item.purchasePrice !== null && Number.isFinite(item.purchasePrice)
          ? round2(item.purchasePrice)
          : null;
      const costPerWear =
        purchasePrice === null
          ? null
          : stats.count === 0
            ? purchasePrice
            : round2(purchasePrice / stats.count);

      return {
        itemId: item.id,
        name: item.name,
        category: item.category,
        slot: slotOf(item.category) ?? null,
        color: item.color,
        season: item.season,
        wearCount: stats.count,
        purchasePrice,
        costPerWear,
        lastWornOn: stats.lastWornOn,
      };
    });

    const sortedAll = [...costItems].sort((a, b) => {
      if (a.costPerWear === null && b.costPerWear === null) return a.itemId - b.itemId;
      if (a.costPerWear === null) return 1;
      if (b.costPerWear === null) return -1;
      return b.costPerWear - a.costPerWear || a.wearCount - b.wearCount || a.itemId - b.itemId;
    });

    const bestValue = costItems
      .filter((entry) => entry.costPerWear !== null && entry.wearCount > 0)
      .sort(
        (a, b) =>
          (a.costPerWear as number) - (b.costPerWear as number) ||
          b.wearCount - a.wearCount ||
          a.itemId - b.itemId
      )
      .slice(0, TOP_OWNERSHIP_LIMIT);

    const highestUnamortized = costItems
      .filter((entry) => entry.costPerWear !== null)
      .sort(
        (a, b) =>
          (b.costPerWear as number) - (a.costPerWear as number) ||
          a.wearCount - b.wearCount ||
          a.itemId - b.itemId
      )
      .slice(0, TOP_OWNERSHIP_LIMIT);

    const pricedItems = costItems.filter((entry) => entry.purchasePrice !== null);
    const totalWardrobeValue = round2(
      pricedItems.reduce((sum, entry) => sum + (entry.purchasePrice as number), 0)
    );
    const averageCostPerWear =
      pricedItems.length === 0
        ? null
        : round2(
            pricedItems.reduce((sum, entry) => sum + (entry.costPerWear as number), 0) / pricedItems.length
          );

    const cutoff = addDays(asOfDate, -STALE_AFTER_DAYS);
    const unwornAlerts: UnwornAlert[] = costItems
      .filter((entry) => entry.lastWornOn === null || entry.lastWornOn < cutoff)
      .map((entry): UnwornAlert => {
        if (entry.lastWornOn === null) {
          return {
            itemId: entry.itemId,
            name: entry.name,
            category: entry.category,
            slot: entry.slot,
            color: entry.color,
            season: entry.season,
            wearCount: entry.wearCount,
            lastWornOn: null,
            daysSinceLastWorn: null,
            purchasePrice: entry.purchasePrice,
            reasonKey: 'unworn.never_worn',
            reasonParams: { lastWornOn: null },
            label: `${entry.name} has never been worn`,
          };
        }
        const days = daysBetween(entry.lastWornOn, asOfDate);
        return {
          itemId: entry.itemId,
          name: entry.name,
          category: entry.category,
          slot: entry.slot,
          color: entry.color,
          season: entry.season,
          wearCount: entry.wearCount,
          lastWornOn: entry.lastWornOn,
          daysSinceLastWorn: days,
          purchasePrice: entry.purchasePrice,
          reasonKey: 'unworn.stale_days',
          reasonParams: { days, lastWornOn: entry.lastWornOn },
          label: `${entry.name} not worn in ${days} days`,
        };
      })
      .sort((a, b) => {
        if (a.daysSinceLastWorn === null && b.daysSinceLastWorn === null) return a.itemId - b.itemId;
        if (a.daysSinceLastWorn === null) return -1;
        if (b.daysSinceLastWorn === null) return 1;
        return b.daysSinceLastWorn - a.daysSinceLastWorn || a.itemId - b.itemId;
      });

    return {
      summary: {
        totalActiveItems: activeItems.length,
        archivedItems,
        totalWardrobeValue,
        averageCostPerWear,
      },
      costPerWear: {
        items: sortedAll,
        bestValue,
        highestUnamortized,
      },
      unwornAlerts,
      colorBalance: this.buildColorBalance(activeItems),
    };
  }

  private buildColorBalance(activeItems: Item[]): ColorBalance {
    const totalItems = activeItems.length;
    const counts = new Map<string, number>();
    let neutralCount = 0;

    for (const item of activeItems) {
      const normalized = normalizeColor(item.color);
      counts.set(normalized, (counts.get(normalized) ?? 0) + 1);
      if (isNeutralColor(item.color)) {
        neutralCount += 1;
      }
    }

    const accentCount = totalItems - neutralCount;
    const topColors: ColorCount[] = [...counts.entries()]
      .map(([color, count]) => ({
        color,
        count,
        ratio: totalItems === 0 ? 0 : round3(count / totalItems),
        isNeutral: isNeutralColor(color),
      }))
      .sort((a, b) => b.count - a.count || a.color.localeCompare(b.color));

    return {
      totalItems,
      neutralCount,
      accentCount,
      neutralRatio: totalItems === 0 ? 0 : round3(neutralCount / totalItems),
      accentRatio: totalItems === 0 ? 0 : round3(accentCount / totalItems),
      topColors,
    };
  }
}
