import { Item } from '../../../domain/entities/Item';
import { MatchingRule, WeakResult } from './MatchingRule';

const BOLD_PATTERNS = new Set([
  'striped',
  'stripe',
  'plaid',
  'checkered',
  'checked',
  'floral',
  'graphic',
  'print',
  'printed',
  'patterned',
  'camo',
  'polka dot',
]);

function isBoldPattern(item: Item): boolean {
  if (!item.pattern) return false;
  return BOLD_PATTERNS.has(item.pattern.trim().toLowerCase());
}

/**
 * Prevents clashing multiple bold patterns in one outfit.
 * Solid and textured pieces always pair freely.
 */
export class PatternBalanceRule implements MatchingRule {
  readonly name = 'pattern';

  score(items: Item[]): number {
    const bold = items.filter(isBoldPattern);
    if (bold.length <= 1) return 100;
    // Soft penalty scaled by how many extra bold patterns compete.
    return Math.max(0, Math.round(100 - (bold.length - 1) * 45));
  }

  weakItems(items: Item[]): WeakResult {
    const bold = items.filter(isBoldPattern);
    if (bold.length <= 1) return { itemIds: [] };
    const pairs: [number, number][] = [];
    for (let i = 0; i < bold.length; i++) {
      for (let j = i + 1; j < bold.length; j++) {
        pairs.push([bold[i].id, bold[j].id]);
      }
    }
    return {
      itemIds: bold.map((item) => item.id),
      pairs,
    };
  }
}
