import { Item } from '../../../domain/entities/Item';
import { MatchingRule, WeakResult } from './MatchingRule';
import { slotOf } from './matchingTables';

type Volume = 'fitted' | 'balanced' | 'relaxed';

const FIT_VOLUME: Readonly<Record<string, Volume>> = {
  slim: 'fitted',
  skinny: 'fitted',
  tailored: 'fitted',
  cropped: 'fitted',
  straight: 'balanced',
  regular: 'balanced',
  classic: 'balanced',
  relaxed: 'relaxed',
  loose: 'relaxed',
  wide: 'relaxed',
  'wide leg': 'relaxed',
  baggy: 'relaxed',
  oversized: 'relaxed',
  boxy: 'relaxed',
};

function volumeOf(item: Item): Volume | null {
  if (!item.fit) return null;
  const key = item.fit.trim().toLowerCase().replace(/[\s_-]+/g, ' ');
  return FIT_VOLUME[key] ?? null;
}

/**
 * Checks visual silhouette/proportion balance between tops and bottoms when fit metadata exists.
 * Returns 100 when fit tags aren't available yet so un-analyzed items aren't penalized.
 */
export class SilhouetteRule implements MatchingRule {
  readonly name = 'silhouette';

  score(items: Item[]): number {
    const weak = this.findWeakPairs(items);
    if (weak.length === 0) return 100;
    return 65;
  }

  weakItems(items: Item[]): WeakResult {
    const pairs = this.findWeakPairs(items);
    if (pairs.length === 0) return { itemIds: [] };
    const itemIds = items
      .map((item) => item.id)
      .filter((id) => pairs.some((pair) => pair.includes(id)));
    return { itemIds, pairs };
  }

  private findWeakPairs(items: Item[]): [number, number][] {
    const tops = items.filter((item) => slotOf(item.category) === 'top');
    const bottoms = items.filter((item) => slotOf(item.category) === 'bottom');
    const weak: [number, number][] = [];

    for (const top of tops) {
      const topVol = volumeOf(top);
      if (!topVol) continue;
      for (const bottom of bottoms) {
        const bottomVol = volumeOf(bottom);
        if (!bottomVol) continue;
        // Flag extreme oversized+baggy only if both are literally oversized/baggy.
        const topRaw = (top.fit ?? '').trim().toLowerCase();
        const bottomRaw = (bottom.fit ?? '').trim().toLowerCase();
        if (
          (topRaw === 'oversized' || topRaw === 'baggy') &&
          (bottomRaw === 'oversized' || bottomRaw === 'baggy')
        ) {
          weak.push([top.id, bottom.id]);
        }
      }
    }
    return weak;
  }
}
