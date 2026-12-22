import { Item } from '../../../domain/entities/Item';
import { evaluateHexHarmony } from './colorHarmony';
import { MatchingRule, WeakResult } from './MatchingRule';
import { colorsMatch } from './matchingTables';
import { share } from './share';

function pairsOf(items: Item[]): [Item, Item][] {
  return items.flatMap((item, index) =>
    items.slice(index + 1).map((other): [Item, Item] => [item, other])
  );
}

function itemHexes(item: Item): string[] {
  return [item.primaryHex, item.secondaryHex].filter((hex): hex is string => Boolean(hex));
}

function pairMatches([first, second]: [Item, Item]): boolean {
  const firstHexes = itemHexes(first);
  const secondHexes = itemHexes(second);

  if (firstHexes.length > 0 && secondHexes.length > 0) {
    // Primary-to-primary check first; secondary colors can bridge an outfit if they harmonize.
    const primary = evaluateHexHarmony(firstHexes[0], secondHexes[0]);
    if (primary?.matches) return true;

    for (const hexA of firstHexes) {
      for (const hexB of secondHexes) {
        const result = evaluateHexHarmony(hexA, hexB);
        if (result?.matches) return true;
      }
    }
    return false;
  }

  // Fallback for legacy items that don't have an analyzed photo palette yet.
  return colorsMatch(first.color, second.color);
}

/**
 * Evaluates outfit color harmony using extracted garment pixel palettes (HSL + CIELAB).
 * Keeps rule name 'color' for full API backwards compatibility.
 */
export class VisualColorHarmonyRule implements MatchingRule {
  readonly name = 'color';

  score(items: Item[]): number {
    const pairs = pairsOf(items);
    if (pairs.length === 0) {
      return 100;
    }
    return share(pairs, pairMatches);
  }

  weakItems(items: Item[]): WeakResult {
    const pairs = pairsOf(items)
      .filter((pair) => !pairMatches(pair))
      .map(([first, second]): [number, number] => [first.id, second.id]);
    const itemIds = items
      .map((item) => item.id)
      .filter((id) => pairs.some((pair) => pair.includes(id)));
    return { itemIds, pairs };
  }
}
