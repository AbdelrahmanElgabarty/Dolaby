export type PhotoStatus = 'none' | 'processing' | 'ready' | 'failed';

export type ItemStatus =
  | 'clean'
  | 'dirty'
  | 'in_laundry'
  | 'washing'
  | 'drying'
  | 'ironing';

export type Occasion = 'casual' | 'work' | 'formal' | 'sport';
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export type OutfitSlot = 'top' | 'bottom' | 'full' | 'outerwear' | 'shoes' | 'accessory';
export type GapPriority = 'high' | 'medium' | 'low';

export interface Item {
  id: number;
  userId: number;
  name: string;
  category: string;
  subCategory?: string | null;
  color: string;
  season: string;
  fabric: string;
  brand?: string | null;
  size?: string | null;
  purchasePrice?: number | null;
  purchaseDate?: string | null;
  condition?: string | null;
  notes?: string | null;
  isArchived?: boolean;
  originalPhotoUrl?: string | null;
  photoUrl?: string | null;
  thumbnailUrl?: string | null;
  photoStatus?: PhotoStatus;
  photoError?: string | null;
  status: ItemStatus;
  createdAt: string;
}

export interface CreateItemPayload {
  name: string;
  category: string;
  subCategory?: string;
  color: string;
  season: string;
  fabric: string;
  brand?: string;
  size?: string;
  purchasePrice?: number;
  purchaseDate?: string;
  condition?: string;
  notes?: string;
  isArchived?: boolean;
}

export interface UpdateItemPayload {
  name?: string;
  category?: string;
  subCategory?: string | null;
  color?: string;
  season?: string;
  fabric?: string;
  brand?: string | null;
  size?: string | null;
  purchasePrice?: number | null;
  purchaseDate?: string | null;
  condition?: string | null;
  notes?: string | null;
  isArchived?: boolean;
}

export interface UploadPhotoResponse extends Item {
  jobId: number;
}

export interface OutfitWithItems {
  id: number;
  userId: number;
  name: string;
  itemIds: number[];
  occasion: string | null;
  season: string | null;
  createdAt: string;
  items: Item[];
}

export interface RuleScore {
  rule: string;
  score: number;
  weakItemIds: number[];
  weakPairs?: [number, number][];
}

export interface RankedOutfit {
  items: Item[];
  totalScore: number;
  breakdown: RuleScore[];
}

export interface WearLog {
  id: number;
  userId: number;
  itemIds: number[];
  wornOn: string;
}

export interface ItemUsage {
  itemId: number;
  name: string;
  category: string;
  count: number;
  lastWornOn: string | null;
}

export interface WearStats {
  mostWorn: ItemUsage[];
  leastWorn: ItemUsage[];
  notWornIn90Days: ItemUsage[];
  weeklySummary: {
    weekStart: string;
    weekEnd: string;
    logCount: number;
    totalWears: number;
    distinctItems: number;
  };
}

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
  occasions: Occasion[];
  seasons: Season[];
  slots: OutfitSlot[];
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

export interface ColorBalance {
  totalItems: number;
  neutralCount: number;
  accentCount: number;
  neutralRatio: number;
  accentRatio: number;
  topColors: Array<{
    color: string;
    count: number;
    ratio: number;
    isNeutral: boolean;
  }>;
}

export interface GapAnalysisReport {
  generatedAt: string;
  asOfDate: string;
  staleThresholdDays: number;
  coverage: CoverageReport;
  outfitUnlocks: {
    baselineOutfitCount: number;
    recommendations: OutfitUnlockRecommendation[];
  };
  ownership: {
    summary: {
      totalActiveItems: number;
      archivedItems: number;
      totalWardrobeValue: number;
      averageCostPerWear: number | null;
    };
    costPerWear: {
      items: ItemCostPerWear[];
      bestValue: ItemCostPerWear[];
      highestUnamortized: ItemCostPerWear[];
    };
    unwornAlerts: UnwornAlert[];
    colorBalance: ColorBalance;
  };
}

export interface PublicUser {
  id: number;
  name: string;
  email: string;
}

export interface Account extends PublicUser {
  avatarUrl?: string | null;
}

export interface AuthResponse {
  token: string;
  user: PublicUser;
}

export type ThemeMode = 'light' | 'dark' | 'system';
export type Language = 'en' | 'ar' | 'ar-EG';
export type AppTab = 'home' | 'studio' | 'closet' | 'insights';
