import sharp from 'sharp';
import { ColorTemperature } from '../../domain/entities/Item';
import { colorTemperatureOf, Rgb, rgbToHex, rgbToHsl } from '../outfits/matching/colorHarmony';

export interface ExtractedPalette {
  primaryHex: string;
  secondaryHex?: string;
  colorTemperature: ColorTemperature;
}

const STUDIO_BG: Rgb = { r: 244, g: 243, b: 239 };
const SAMPLE_SIZE = 128;
const QUANT_STEP = 16;

function rgbDist(a: Rgb, b: Rgb): number {
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function bucketKey(r: number, g: number, b: number): string {
  return `${Math.floor(r / QUANT_STEP)},${Math.floor(g / QUANT_STEP)},${Math.floor(b / QUANT_STEP)}`;
}

interface Bucket {
  count: number;
  sumR: number;
  sumG: number;
  sumB: number;
}

function bucketRgb(bucket: Bucket): Rgb {
  return {
    r: bucket.sumR / bucket.count,
    g: bucket.sumG / bucket.count,
    b: bucket.sumB / bucket.count,
  };
}

/**
 * Extracts dominant and optional secondary hex colors directly from the garment pixels.
 * Ignores transparent pixels, the #F4F3EF studio background, and detected corner backdrop pixels.
 */
export async function extractPaletteFromImage(input: Buffer): Promise<ExtractedPalette | null> {
  const { data, info } = await sharp(input)
    .rotate()
    .resize({ width: SAMPLE_SIZE, height: SAMPLE_SIZE, fit: 'inside', withoutEnlargement: true })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height } = info;
  if (width < 4 || height < 4) return null;

  const corners: Array<[number, number]> = [
    [0, 0],
    [width - 1, 0],
    [0, height - 1],
    [width - 1, height - 1],
  ];
  const cornerColors: Rgb[] = corners
    .map(([x, y]) => {
      const idx = (y * width + x) * 4;
      return data[idx + 3] > 200 ? { r: data[idx], g: data[idx + 1], b: data[idx + 2] } : null;
    })
    .filter((c): c is Rgb => c !== null);

  const buckets = new Map<string, Bucket>();
  let totalSampled = 0;

  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3];
    if (alpha < 180) continue;

    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const pixel: Rgb = { r, g, b };

    // Skip the standard Dolaby studio background (#F4F3EF) and matching corner background.
    if (rgbDist(pixel, STUDIO_BG) <= 18) continue;
    if (cornerColors.length >= 3 && cornerColors.some((c) => rgbDist(pixel, c) <= 20)) continue;

    const key = bucketKey(r, g, b);
    const existing = buckets.get(key);
    if (existing) {
      existing.count += 1;
      existing.sumR += r;
      existing.sumG += g;
      existing.sumB += b;
    } else {
      buckets.set(key, { count: 1, sumR: r, sumG: g, sumB: b });
    }
    totalSampled += 1;
  }

  // Fallback for white/cream garments on a white studio backdrop: sample center region.
  if (totalSampled < 20) {
    const startX = Math.floor(width * 0.25);
    const endX = Math.floor(width * 0.75);
    const startY = Math.floor(height * 0.25);
    const endY = Math.floor(height * 0.75);
    for (let y = startY; y < endY; y++) {
      for (let x = startX; x < endX; x++) {
        const idx = (y * width + x) * 4;
        if (data[idx + 3] < 180) continue;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const key = bucketKey(r, g, b);
        const existing = buckets.get(key);
        if (existing) {
          existing.count += 1;
          existing.sumR += r;
          existing.sumG += g;
          existing.sumB += b;
        } else {
          buckets.set(key, { count: 1, sumR: r, sumG: g, sumB: b });
        }
        totalSampled += 1;
      }
    }
  }

  if (totalSampled === 0 || buckets.size === 0) return null;

  const sorted = [...buckets.values()].sort((a, b) => b.count - a.count);
  const primaryRgb = bucketRgb(sorted[0]);
  const primaryHex = rgbToHex(primaryRgb);
  const colorTemperature = colorTemperatureOf(rgbToHsl(primaryRgb));

  let secondaryHex: string | undefined;
  const minSecondaryCount = Math.max(12, Math.floor(totalSampled * 0.12));
  for (let i = 1; i < sorted.length; i++) {
    const candidate = sorted[i];
    if (candidate.count < minSecondaryCount) break;
    const candidateRgb = bucketRgb(candidate);
    if (rgbDist(primaryRgb, candidateRgb) >= 38) {
      secondaryHex = rgbToHex(candidateRgb);
      break;
    }
  }

  return { primaryHex, secondaryHex, colorTemperature };
}
