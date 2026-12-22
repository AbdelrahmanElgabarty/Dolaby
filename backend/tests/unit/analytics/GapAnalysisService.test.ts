import { Item } from '../../../src/domain/entities/Item';
import { ItemStatus } from '../../../src/domain/enums/ItemStatus';
import { Occasion } from '../../../src/domain/enums/Occasion';
import { Season } from '../../../src/domain/enums/Season';
import { WearLog } from '../../../src/domain/entities/WearLog';
import { InMemoryItemRepository } from '../../../src/repositories/implementations/InMemoryItemRepository';
import { InMemoryWearLogRepository } from '../../../src/repositories/implementations/InMemoryWearLogRepository';
import { GapAnalysisService } from '../../../src/services/analytics/GapAnalysisService';
import { createDefaultRules } from '../../../src/services/outfits/matching/defaultRules';
import { MatchingEngine } from '../../../src/services/outfits/matching/MatchingEngine';
import { ItemService } from '../../../src/services/items/ItemService';
import { WearLogService } from '../../../src/services/wearlog/WearLogService';
import { FakeClock } from '../../helpers/FakeClock';

describe('GapAnalysisService', () => {
  const fixedNow = new Date('2026-11-06T12:00:00.000Z');
  let clock: FakeClock;
  let itemRepo: InMemoryItemRepository;
  let itemService: ItemService;
  let wearLogRepo: InMemoryWearLogRepository;
  let wearLogService: WearLogService;
  let service: GapAnalysisService;

  beforeEach(() => {
    clock = new FakeClock(fixedNow);
    itemRepo = new InMemoryItemRepository();
    itemService = new ItemService(itemRepo);
    wearLogRepo = new InMemoryWearLogRepository();
    wearLogService = new WearLogService(itemService, wearLogRepo, clock);
    service = new GapAnalysisService(
      itemService,
      wearLogService,
      new MatchingEngine(createDefaultRules()),
      clock
    );
  });

  const addItem = (
    userId: number,
    overrides: Partial<Omit<Item, 'id' | 'userId' | 'status' | 'createdAt'>> & {
      name: string;
      category: string;
      color: string;
      season: string;
    }
  ) =>
    itemService.addItem({
      userId,
      fabric: 'cotton',
      ...overrides,
    });

  const logWear = (userId: number, itemIds: number[], wornOn: string): Promise<WearLog> =>
    wearLogRepo.create({ userId, itemIds, wornOn });

  describe('coverage matrix and hard gaps', () => {
    it('counts Occasion x Season x OutfitSlot across active items only and flags empty cells', async () => {
      await addItem(1, {
        name: 'White Shirt',
        category: 'shirt',
        color: 'white',
        season: 'All Season',
      });
      await addItem(1, {
        name: 'Winter Coat',
        category: 'coat',
        color: 'black',
        season: 'Winter',
      });
      await addItem(1, {
        name: 'Archived Sneakers',
        category: 'sneakers',
        color: 'white',
        season: 'All Season',
        isArchived: true,
      });

      const report = await service.analyze(1);
      const { matrix, hardGaps, totalCells, filledCells, coveragePercent } = report.coverage;

      expect(totalCells).toBe(4 * 4 * 6);
      // Shirt covers 3 occasions x 4 seasons = 12 cells.
      // Coat covers 3 occasions x 1 season (winter) = 3 cells.
      expect(filledCells).toBe(15);
      expect(hardGaps).toHaveLength(96 - 15);
      expect(coveragePercent).toBe(15.63);

      expect(matrix[Occasion.WORK][Season.SPRING].top).toBe(1);
      expect(matrix[Occasion.FORMAL][Season.WINTER].outerwear).toBe(1);
      expect(matrix[Occasion.FORMAL][Season.SUMMER].outerwear).toBe(0);
      expect(matrix[Occasion.SPORT][Season.SUMMER].top).toBe(0);
      // Archived sneakers must not appear in coverage.
      expect(matrix[Occasion.CASUAL][Season.SUMMER].shoes).toBe(0);

      const missingShoesGap = hardGaps.find(
        (g) => g.occasion === Occasion.SPORT && g.season === Season.WINTER && g.slot === 'shoes'
      );
      expect(missingShoesGap).toEqual({
        occasion: Occasion.SPORT,
        season: Season.WINTER,
        slot: 'shoes',
        priority: 'high',
        reasonKey: 'gap.missing_slot',
        reasonParams: {
          occasion: Occasion.SPORT,
          season: Season.WINTER,
          slot: 'shoes',
        },
        label: '0 winter sport shoes',
      });
    });

    it('returns zeroed summary and empty color ratios for an empty closet', async () => {
      const report = await service.analyze(1);

      expect(report.coverage.filledCells).toBe(0);
      expect(report.coverage.coveragePercent).toBe(0);
      expect(report.coverage.hardGaps).toHaveLength(96);
      expect(report.ownership.summary).toEqual({
        totalActiveItems: 0,
        archivedItems: 0,
        totalWardrobeValue: 0,
        averageCostPerWear: null,
      });
      expect(report.ownership.colorBalance).toEqual({
        totalItems: 0,
        neutralCount: 0,
        accentCount: 0,
        neutralRatio: 0,
        accentRatio: 0,
        topColors: [],
      });
      // Empty closet can still unlock a complete outfit with a full-body piece (suit).
      expect(report.outfitUnlocks.baselineOutfitCount).toBe(0);
      expect(report.outfitUnlocks.recommendations[0]).toMatchObject({
        id: 'black_suit',
        slot: 'full',
        unlockedCount: 1,
        sampleOccasions: [Occasion.WORK, Occasion.FORMAL],
        reasonKey: 'unlock.adds_outfits',
      });
    });
  });

  describe('outfit-unlock simulator', () => {
    it('accurately counts net-new valid outfits using MatchingEngine and avoids duplicate archetypes', async () => {
      await addItem(1, { name: 'White Shirt', category: 'shirt', color: 'white', season: 'All Season' });
      await addItem(1, { name: 'Light Blue Shirt', category: 'shirt', color: 'light blue', season: 'All Season' });
      await addItem(1, { name: 'Grey Shirt', category: 'shirt', color: 'grey', season: 'All Season' });

      const report = await service.analyze(1);
      expect(report.outfitUnlocks.baselineOutfitCount).toBe(0);

      const chinos = report.outfitUnlocks.recommendations.find((r) => r.id === 'beige_chinos');
      expect(chinos).toBeDefined();
      expect(chinos).toMatchObject({
        slot: 'bottom',
        category: 'chinos',
        color: 'beige',
        season: 'All Season',
        unlockedCount: 3,
        unlockedByOccasion: { casual: 3, work: 3 },
        reasonKey: 'unlock.adds_outfits',
        reasonParams: {
          category: 'chinos',
          color: 'beige',
          season: 'All Season',
          occasion: Occasion.CASUAL,
          unlockedCount: 3,
        },
      });

      const trousers = report.outfitUnlocks.recommendations.find((r) => r.id === 'black_trousers');
      expect(trousers).toMatchObject({
        unlockedCount: 3,
        unlockedByOccasion: { casual: 3, work: 3, formal: 3 },
      });

      // White All Season shirt is already owned, so it should not be recommended.
      expect(report.outfitUnlocks.recommendations.find((r) => r.id === 'white_shirt')).toBeUndefined();
    });

    it('scores extra slots (shoes/outerwear) on top of an existing valid base', async () => {
      await addItem(1, { name: 'White Shirt', category: 'shirt', color: 'white', season: 'All Season' });
      await addItem(1, { name: 'Black Trousers', category: 'trousers', color: 'black', season: 'All Season' });

      const report = await service.analyze(1);
      expect(report.outfitUnlocks.baselineOutfitCount).toBe(1);

      const dressShoes = report.outfitUnlocks.recommendations.find((r) => r.id === 'black_dress_shoes');
      expect(dressShoes).toMatchObject({
        slot: 'shoes',
        unlockedCount: 1,
        unlockedByOccasion: { work: 1, formal: 1 },
      });
      // Both white shirt and black trousers are already owned.
      expect(report.outfitUnlocks.recommendations.find((r) => r.id === 'white_shirt')).toBeUndefined();
      expect(report.outfitUnlocks.recommendations.find((r) => r.id === 'black_trousers')).toBeUndefined();
    });

    it('handles large closets quickly by bounding combinations', async () => {
      for (let i = 0; i < 10; i += 1) {
        await addItem(1, { name: `Shirt ${i}`, category: 'shirt', color: i % 2 === 0 ? 'white' : 'blue', season: 'All Season' });
        await addItem(1, { name: `Trousers ${i}`, category: 'trousers', color: 'black', season: 'All Season' });
        await addItem(1, { name: `Shoes ${i}`, category: 'sneakers', color: 'grey', season: 'All Season' });
      }

      const start = Date.now();
      const report = await service.analyze(1);
      const elapsed = Date.now() - start;

      expect(elapsed).toBeLessThan(1500);
      expect(report.outfitUnlocks.baselineOutfitCount).toBeGreaterThan(0);
    });
  });

  describe('ownership intelligence', () => {
    it('calculates cost-per-wear, summary, 90-day unworn alerts with fixed Clock, and color balance', async () => {
      const shirt = await addItem(1, {
        name: 'Oxford Shirt',
        category: 'shirt',
        color: 'white',
        season: 'All Season',
        purchasePrice: 100,
      });
      const jacket = await addItem(1, {
        name: 'Red Jacket',
        category: 'jacket',
        color: 'red',
        season: 'Autumn',
        purchasePrice: 200,
      });
      const jeans = await addItem(1, {
        name: 'Denim Jeans',
        category: 'jeans',
        color: 'denim',
        season: 'All Season',
        purchasePrice: 60,
      });
      const gift = await addItem(1, {
        name: 'Gift Scarf',
        category: 'accessory',
        color: 'olive',
        season: 'Winter',
      });
      await addItem(1, {
        name: 'Old Archived Tee',
        category: 't shirt',
        color: 'purple',
        season: 'Summer',
        purchasePrice: 40,
        isArchived: true,
      });

      // today = 2026-11-06; cutoff = 2026-08-08 (90 days earlier)
      // Shirt worn 4 times, most recently on exact 90-day boundary -> NOT flagged as unworn.
      await logWear(1, [shirt.id], '2026-08-08');
      await logWear(1, [shirt.id], '2026-07-01');
      await logWear(1, [shirt.id], '2026-06-01');
      await logWear(1, [shirt.id], '2026-05-01');
      // Jeans worn 1 time, 91 days ago -> flagged as unworn!
      await logWear(1, [jeans.id], '2026-08-07');
      // Jacket & gift never worn -> costPerWear(jacket) = 200, costPerWear(gift) = null.

      const report = await service.analyze(1);

      expect(report.asOfDate).toBe('2026-11-06');
      expect(report.staleThresholdDays).toBe(90);
      expect(report.ownership.summary).toEqual({
        totalActiveItems: 4,
        archivedItems: 1,
        totalWardrobeValue: 360,
        averageCostPerWear: 95, // (25 + 60 + 200) / 3
      });

      expect(report.ownership.costPerWear.bestValue.map((i) => [i.itemId, i.wearCount, i.costPerWear])).toEqual([
        [shirt.id, 4, 25],
        [jeans.id, 1, 60],
      ]);
      expect(
        report.ownership.costPerWear.highestUnamortized.map((i) => [i.itemId, i.wearCount, i.costPerWear])
      ).toEqual([
        [jacket.id, 0, 200],
        [jeans.id, 1, 60],
        [shirt.id, 4, 25],
      ]);
      expect(report.ownership.costPerWear.items.find((i) => i.itemId === gift.id)).toMatchObject({
        purchasePrice: null,
        costPerWear: null,
        wearCount: 0,
      });

      // 90-day unworn alerts: never-worn first (jacket, gift), then 91-day stale (jeans). Shirt (90 days) excluded.
      expect(
        report.ownership.unwornAlerts.map((a) => ({
          itemId: a.itemId,
          days: a.daysSinceLastWorn,
          reasonKey: a.reasonKey,
        }))
      ).toEqual([
        { itemId: jacket.id, days: null, reasonKey: 'unworn.never_worn' },
        { itemId: gift.id, days: null, reasonKey: 'unworn.never_worn' },
        { itemId: jeans.id, days: 91, reasonKey: 'unworn.stale_days' },
      ]);

      // Color balance (active only): white (neutral), denim -> navy (neutral), red (accent), olive -> green (accent)
      expect(report.ownership.colorBalance).toEqual({
        totalItems: 4,
        neutralCount: 2,
        accentCount: 2,
        neutralRatio: 0.5,
        accentRatio: 0.5,
        topColors: [
          { color: 'green', count: 1, ratio: 0.25, isNeutral: false },
          { color: 'navy', count: 1, ratio: 0.25, isNeutral: true },
          { color: 'red', count: 1, ratio: 0.25, isNeutral: false },
          { color: 'white', count: 1, ratio: 0.25, isNeutral: true },
        ],
      });

      // Laundry/ironing chores must not be surfaced as gap recommendations.
      const serialized = JSON.stringify(report).toLowerCase();
      expect(serialized).not.toContain('laundry');
      expect(serialized).not.toContain('ironing');
      expect(serialized).not.toContain('washing');
      expect(shirt.status).toBe(ItemStatus.CLEAN);
    });

    it('strictly isolates User A from User B items and wear logs', async () => {
      const aShirt = await addItem(1, {
        name: 'A Shirt',
        category: 'shirt',
        color: 'white',
        season: 'All Season',
        purchasePrice: 50,
      });
      const bShirt = await addItem(2, {
        name: 'B Expensive Coat',
        category: 'coat',
        color: 'red',
        season: 'Winter',
        purchasePrice: 900,
      });
      await logWear(1, [aShirt.id], '2026-11-05');
      await logWear(2, [bShirt.id], '2026-11-05');
      await logWear(2, [aShirt.id], '2026-11-04'); // even if somehow corrupted in storage, B's log isn't fetched for A

      const reportA = await service.analyze(1);
      expect(reportA.ownership.summary.totalActiveItems).toBe(1);
      expect(reportA.ownership.summary.totalWardrobeValue).toBe(50);
      expect(reportA.ownership.costPerWear.items).toHaveLength(1);
      expect(reportA.ownership.costPerWear.items[0]).toMatchObject({
        itemId: aShirt.id,
        wearCount: 1,
        costPerWear: 50,
      });
      expect(reportA.ownership.colorBalance.neutralCount).toBe(1);
    });
  });
});
