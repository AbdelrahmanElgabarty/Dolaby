import { QUICK_COLORS } from './constants';

const COLOR_RGB_MAP: Array<{ name: string; r: number; g: number; b: number }> = [
  { name: 'Black', r: 24, g: 24, b: 27 },
  { name: 'White', r: 245, g: 244, b: 240 },
  { name: 'Grey', r: 130, g: 130, b: 135 },
  { name: 'Navy', r: 27, g: 42, b: 74 },
  { name: 'Blue', r: 59, g: 112, b: 178 },
  { name: 'Brown', r: 116, g: 76, b: 50 },
  { name: 'Beige', r: 212, g: 194, b: 168 },
  { name: 'Green', r: 64, g: 112, b: 78 },
  { name: 'Olive', r: 102, g: 110, b: 64 },
  { name: 'Red', r: 170, g: 46, b: 46 },
  { name: 'Burgundy', r: 112, g: 36, b: 48 },
  { name: 'Yellow', r: 216, g: 184, b: 74 },
  { name: 'Orange', r: 204, g: 110, b: 48 },
  { name: 'Pink', r: 214, g: 146, b: 164 },
  { name: 'Purple', r: 112, g: 76, b: 144 },
];

const ALLOWED_COLOR_NAMES = new Set(QUICK_COLORS.map((c) => c.toLowerCase()));

function rgbDistance(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

/**
 * Samples the center 40% of the snapped garment image (avoiding room edges/walls)
 * and returns the closest matching quick color chip name immediately in-browser.
 */
export async function detectDominantColorName(blob: Blob): Promise<string | null> {
  if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') {
    return null;
  }
  try {
    const bitmap = await createImageBitmap(blob);
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.drawImage(bitmap, 0, 0, size, size);
    bitmap.close();

    const start = Math.floor(size * 0.3);
    const span = Math.floor(size * 0.4);
    const pixels = ctx.getImageData(start, start, span, span).data;

    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let count = 0;

    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] < 180) continue;
      sumR += pixels[i];
      sumG += pixels[i + 1];
      sumB += pixels[i + 2];
      count += 1;
    }
    if (count === 0) return null;

    const avgR = sumR / count;
    const avgG = sumG / count;
    const avgB = sumB / count;

    let bestName: string | null = null;
    let bestDist = Infinity;

    for (const candidate of COLOR_RGB_MAP) {
      if (!ALLOWED_COLOR_NAMES.has(candidate.name.toLowerCase())) continue;
      const d = rgbDistance(avgR, avgG, avgB, candidate.r, candidate.g, candidate.b);
      if (d < bestDist) {
        bestDist = d;
        bestName = candidate.name;
      }
    }

    return bestName;
  } catch {
    return null;
  }
}

/** Parses a stored season string like "Spring, Autumn" into selected chip values. */
export function parseSelectedSeasons(raw: string): string[] {
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned || cleaned === 'all' || cleaned === 'all season' || cleaned === 'all seasons') {
    return ['All Season'];
  }
  const map: Record<string, string> = {
    spring: 'Spring',
    summer: 'Summer',
    autumn: 'Autumn',
    fall: 'Autumn',
    winter: 'Winter',
  };
  const found = raw
    .split(/[,/|]+/)
    .map((part) => map[part.trim().toLowerCase()])
    .filter((v): v is string => Boolean(v));
  const unique = [...new Set(found)];
  return unique.length > 0 ? unique : ['All Season'];
}

/** Toggles a season chip while keeping All Season mutually exclusive with individual seasons. */
export function toggleSeasonSelection(currentRaw: string, clicked: string): string {
  if (clicked === 'All Season') return 'All Season';
  const current = parseSelectedSeasons(currentRaw).filter((s) => s !== 'All Season');
  const next = current.includes(clicked)
    ? current.filter((s) => s !== clicked)
    : [...current, clicked];
  if (next.length === 0 || next.length >= 4) return 'All Season';
  const order = ['Spring', 'Summer', 'Autumn', 'Winter'];
  return next.sort((a, b) => order.indexOf(a) - order.indexOf(b)).join(', ');
}
