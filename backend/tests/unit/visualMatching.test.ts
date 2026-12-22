import sharp from 'sharp';
import { Item } from '../../src/domain/entities/Item';
import { ItemStatus } from '../../src/domain/enums/ItemStatus';
import { extractPaletteFromImage } from '../../src/services/media/paletteExtractor';
import { evaluateHexHarmony } from '../../src/services/outfits/matching/colorHarmony';
import { FormalityRule } from '../../src/services/outfits/matching/FormalityRule';
import { PatternBalanceRule } from '../../src/services/outfits/matching/PatternBalanceRule';
import { SilhouetteRule } from '../../src/services/outfits/matching/SilhouetteRule';
import { VisualColorHarmonyRule } from '../../src/services/outfits/matching/VisualColorHarmonyRule';

function makeItem(overrides: Partial<Item> & { id: number }): Item {
  return {
    userId: 1,
    name: `Item ${overrides.id}`,
    category: 'top',
    color: 'unknown',
    season: 'All Season',
    fabric: 'cotton',
    status: ItemStatus.CLEAN,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
}

async function makeStudioGarmentImage(
  bg: { r: number; g: number; b: number },
  fg: { r: number; g: number; b: number },
  accent?: { r: number; g: number; b: number }
): Promise<Buffer> {
  const width = 64;
  const height = 64;
  const data = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      let color = bg;
      if (x >= 16 && x < 48 && y >= 12 && y < 52) {
        color = accent && y >= 40 ? accent : fg;
      }
      data[idx] = color.r;
      data[idx + 1] = color.g;
      data[idx + 2] = color.b;
      data[idx + 3] = 255;
    }
  }
  return sharp(data, { raw: { width, height, channels: 4 } }).png().toBuffer();
}

describe('extractPaletteFromImage', () => {
  it('ignores the #F4F3EF studio background and extracts dominant garment hex', async () => {
    const buffer = await makeStudioGarmentImage(
      { r: 244, g: 243, b: 239 },
      { r: 155, g: 185, b: 210 }
    );
    const palette = await extractPaletteFromImage(buffer);
    expect(palette).not.toBeNull();
    expect(palette?.primaryHex).toBe('#9BB9D2');
    expect(palette?.colorTemperature).toBe('cool');
    expect(palette?.secondaryHex).toBeUndefined();
  });

  it('extracts a distinct secondary accent color when >= 12% of garment pixels', async () => {
    const buffer = await makeStudioGarmentImage(
      { r: 244, g: 243, b: 239 },
      { r: 180, g: 90, b: 60 },
      { r: 25, g: 30, b: 35 }
    );
    const palette = await extractPaletteFromImage(buffer);
    expect(palette?.primaryHex).toBe('#B45A3C');
    expect(palette?.secondaryHex).toBe('#191E23');
    expect(palette?.colorTemperature).toBe('warm');
  });
});

describe('evaluateHexHarmony', () => {
  it('matches wardrobe neutrals with vivid colors', () => {
    expect(evaluateHexHarmony('#1A1A1A', '#C83E2B')?.matches).toBe(true);
    expect(evaluateHexHarmony('#E8DFD1', '#4C6F91')?.matches).toBe(true);
  });

  it('matches tonal/monochrome light blue with deep blue', () => {
    const res = evaluateHexHarmony('#A8C2D8', '#6B8FB0');
    expect(res?.matches).toBe(true);
    expect(res?.relation).toBe('monochrome');
  });

  it('flags clashing high-saturation mid-tones', () => {
    const res = evaluateHexHarmony('#E62020', '#20B520');
    expect(res?.matches).toBe(false);
    expect(res?.relation).toBe('clash');
  });
});

describe('VisualColorHarmonyRule', () => {
  const rule = new VisualColorHarmonyRule();

  it('uses extracted hex palettes even when color names are missing or misleading', () => {
    const clashA = makeItem({ id: 1, color: 'unknown', primaryHex: '#E62020' });
    const clashB = makeItem({ id: 2, color: 'unknown', primaryHex: '#20B520' });
    expect(rule.score([clashA, clashB])).toBe(0);
    expect(rule.weakItems([clashA, clashB]).pairs).toEqual([[1, 2]]);

    const neutralTop = makeItem({ id: 3, color: 'mystery', primaryHex: '#F0EDE6' });
    expect(rule.score([neutralTop, clashA])).toBe(100);
  });

  it('falls back to legacy color names when hex palettes are absent', () => {
    const blackTop = makeItem({ id: 1, color: 'black' });
    const blueJeans = makeItem({ id: 2, color: 'light blue' });
    expect(rule.score([blackTop, blueJeans])).toBe(100);
  });
});

describe('PatternBalanceRule, SilhouetteRule, FormalityRule', () => {
  it('penalizes multiple bold patterns in one outfit', () => {
    const rule = new PatternBalanceRule();
    const striped = makeItem({ id: 1, pattern: 'striped' });
    const plaid = makeItem({ id: 2, pattern: 'plaid' });
    const solid = makeItem({ id: 3, pattern: 'solid' });
    expect(rule.score([striped, solid])).toBe(100);
    expect(rule.score([striped, plaid])).toBeLessThan(100);
    expect(rule.weakItems([striped, plaid]).pairs).toEqual([[1, 2]]);
  });

  it('flags oversized top paired with baggy bottom only when fit tags exist', () => {
    const rule = new SilhouetteRule();
    const top = makeItem({ id: 1, category: 'shirt', fit: 'oversized' });
    const bottom = makeItem({ id: 2, category: 'jeans', fit: 'baggy' });
    const straightBottom = makeItem({ id: 3, category: 'jeans', fit: 'straight' });
    expect(rule.score([top, straightBottom])).toBe(100);
    expect(rule.score([top, bottom])).toBeLessThan(100);
  });

  it('flags wide formality clashes like gym shorts with a blazer', () => {
    const rule = new FormalityRule();
    const shorts = makeItem({ id: 1, category: 'shorts', formality: 1 });
    const blazer = makeItem({ id: 2, category: 'blazer', formality: 4 });
    expect(rule.score([shorts, blazer])).toBeLessThan(60);
    expect(rule.weakItems([shorts, blazer]).itemIds).toEqual([1, 2]);
  });
});
