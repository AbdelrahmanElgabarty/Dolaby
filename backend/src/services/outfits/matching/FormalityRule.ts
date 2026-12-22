import { Item } from '../../../domain/entities/Item';
import { MatchingRule, WeakResult } from './MatchingRule';
import { normalizeCategory } from './matchingTables';

const CATEGORY_FORMALITY: Readonly<Record<string, number>> = {
  sweatpants: 1,
  leggings: 1,
  shorts: 1,
  hoodie: 2,
  't shirt': 2,
  jeans: 2,
  sneakers: 2,
  sandals: 2,
  jacket: 2,
  top: 2,
  sweater: 3,
  chinos: 3,
  boots: 3,
  loafers: 3,
  skirt: 3,
  blouse: 3,
  shirt: 3,
  trousers: 3,
  dress: 3,
  coat: 3,
  blazer: 4,
  heels: 4,
  'dress shoes': 4,
  suit: 5,
};

function formalityOf(item: Item): number | null {
  if (typeof item.formality === 'number' && Number.isFinite(item.formality)) {
    return Math.max(1, Math.min(5, Math.round(item.formality)));
  }
  const cat = normalizeCategory(item.category);
  return CATEGORY_FORMALITY[cat] ?? null;
}

/**
 * Ensures pieces in an outfit sit within a coherent formality range.
 * Flags wide clashes (e.g. gym shorts [1] with a blazer [4]).
 */
export class FormalityRule implements MatchingRule {
  readonly name = 'formality';

  score(items: Item[]): number {
    const levels = items
      .map((item) => formalityOf(item))
      .filter((level): level is number => level !== null);
    if (levels.length <= 1) return 100;
    const spread = Math.max(...levels) - Math.min(...levels);
    if (spread <= 1) return 100;
    if (spread === 2) return 80;
    if (spread === 3) return 45;
    return 15;
  }

  weakItems(items: Item[]): WeakResult {
    const scored = items
      .map((item) => ({ id: item.id, level: formalityOf(item) }))
      .filter((entry): entry is { id: number; level: number } => entry.level !== null);
    if (scored.length <= 1) return { itemIds: [] };

    const levels = scored.map((e) => e.level);
    const min = Math.min(...levels);
    const max = Math.max(...levels);
    if (max - min <= 1) return { itemIds: [] };

    if (scored.length === 2) {
      return { itemIds: scored.map((entry) => entry.id) };
    }

    const median = [...levels].sort((a, b) => a - b)[Math.floor(levels.length / 2)];
    const outliers = scored
      .filter((entry) => Math.abs(entry.level - median) >= 1 && (entry.level === min || entry.level === max))
      .map((entry) => entry.id);

    return { itemIds: outliers.length > 0 ? outliers : scored.filter((e) => e.level === min || e.level === max).map((e) => e.id) };
  }
}
