import { ColorTemperature } from '../../../domain/entities/Item';

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export interface Hsl {
  /** Hue in [0, 360) */
  h: number;
  /** Saturation in [0, 1] */
  s: number;
  /** Lightness in [0, 1] */
  l: number;
}

export interface Lab {
  l: number;
  a: number;
  b: number;
}

function clampByte(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

export function rgbToHex({ r, g, b }: Rgb): string {
  const toHex = (n: number) => clampByte(n).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

export function hexToRgb(hex: string): Rgb | null {
  const cleaned = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) return null;
  return {
    r: parseInt(cleaned.slice(0, 2), 16),
    g: parseInt(cleaned.slice(2, 4), 16),
    b: parseInt(cleaned.slice(4, 6), 16),
  };
}

export function rgbToHsl({ r, g, b }: Rgb): Hsl {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;

  if (d === 0) {
    return { h: 0, s: 0, l };
  }

  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  switch (max) {
    case rn:
      h = (gn - bn) / d + (gn < bn ? 6 : 0);
      break;
    case gn:
      h = (bn - rn) / d + 2;
      break;
    default:
      h = (rn - gn) / d + 4;
      break;
  }
  return { h: h * 60, s, l };
}

function srgbToLinear(c: number): number {
  const n = c / 255;
  return n <= 0.04045 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4);
}

/** Converts sRGB to approximate CIELAB (D65) for perceptual distance comparisons. */
export function rgbToLab(rgb: Rgb): Lab {
  const rl = srgbToLinear(rgb.r);
  const gl = srgbToLinear(rgb.g);
  const bl = srgbToLinear(rgb.b);

  const x = (0.4124 * rl + 0.3576 * gl + 0.1805 * bl) / 0.95047;
  const y = 0.2126 * rl + 0.7152 * gl + 0.0722 * bl;
  const z = (0.0193 * rl + 0.1192 * gl + 0.9505 * bl) / 1.08883;

  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);

  return {
    l: 116 * fy - 16,
    a: 500 * (fx - fy),
    b: 200 * (fy - fz),
  };
}

export function deltaE76(a: Lab, b: Lab): number {
  const dl = a.l - b.l;
  const da = a.a - b.a;
  const db = a.b - b.b;
  return Math.sqrt(dl * dl + da * da + db * db);
}

export function hueDistance(h1: number, h2: number): number {
  const diff = Math.abs(((h1 % 360) + 360) % 360 - ((h2 % 360) + 360) % 360);
  return Math.min(diff, 360 - diff);
}

/**
 * Fashion neutrals include low-saturation colors (black, white, grey, taupe, beige, cream),
 * very dark shades (espresso, charcoal, deep navy), and muted blue-slate/denim tones.
 */
export function isNeutralHsl(hsl: Hsl): boolean {
  if (hsl.l <= 0.17 || hsl.l >= 0.9) return true;
  if (hsl.s <= 0.16) return true;
  // Muted earth/beige/cream/camel tones (hue 20°–55°) act as wardrobe neutrals.
  if (hsl.h >= 18 && hsl.h <= 55 && hsl.s <= 0.42 && hsl.l >= 0.45) return true;
  // Deep muted navy/indigo acts as a wardrobe neutral.
  if (hsl.h >= 200 && hsl.h <= 250 && hsl.l <= 0.3 && hsl.s <= 0.55) return true;
  return false;
}

export function colorTemperatureOf(hsl: Hsl): ColorTemperature {
  if (hsl.s <= 0.12 || hsl.l <= 0.12 || hsl.l >= 0.93) return 'neutral';
  // Warm: reds, oranges, yellows, warm browns (0–70° or 315–360°).
  if (hsl.h <= 70 || hsl.h >= 315) return 'warm';
  // Cool: greens, teals, blues, purples (140–285°).
  if (hsl.h >= 140 && hsl.h <= 285) return 'cool';
  return 'neutral';
}

export type HarmonyRelation =
  | 'neutral'
  | 'monochrome'
  | 'analogous'
  | 'complementary'
  | 'contrast'
  | 'clash';

export interface ColorHarmonyResult {
  matches: boolean;
  relation: HarmonyRelation;
  deltaE: number;
  hueDiff: number;
}

/**
 * Judges whether two garment hex colors harmonize using real HSL + CIELAB color theory.
 */
export function evaluateHexHarmony(hexA: string, hexB: string): ColorHarmonyResult | null {
  const rgbA = hexToRgb(hexA);
  const rgbB = hexToRgb(hexB);
  if (!rgbA || !rgbB) return null;

  const hslA = rgbToHsl(rgbA);
  const hslB = rgbToHsl(rgbB);
  const dE = deltaE76(rgbToLab(rgbA), rgbToLab(rgbB));
  const hDiff = hueDistance(hslA.h, hslB.h);
  const lDiff = Math.abs(hslA.l - hslB.l);

  // 1. Wardrobe neutrals pair with everything.
  if (isNeutralHsl(hslA) || isNeutralHsl(hslB)) {
    return { matches: true, relation: 'neutral', deltaE: dE, hueDiff: hDiff };
  }

  // 2. Monochrome / tonal (very close color or hue family).
  if (dE <= 18 || hDiff <= 22) {
    return { matches: true, relation: 'monochrome', deltaE: dE, hueDiff: hDiff };
  }

  // 3. Analogous (neighboring hues on the color wheel).
  if (hDiff <= 55) {
    return { matches: true, relation: 'analogous', deltaE: dE, hueDiff: hDiff };
  }

  // 4. Strong light-vs-dark contrast with at least one muted tone looks intentional.
  if (lDiff >= 0.32 && (hslA.s <= 0.55 || hslB.s <= 0.55)) {
    return { matches: true, relation: 'contrast', deltaE: dE, hueDiff: hDiff };
  }

  // 5. Complementary / split-complementary when saturation isn't neon-clashing.
  if (hDiff >= 145 && hDiff <= 215 && hslA.s + hslB.s <= 1.25) {
    return { matches: true, relation: 'complementary', deltaE: dE, hueDiff: hDiff };
  }

  // 6. Clashing mid-tone high-saturation colors (e.g. bright red + bright green, vivid purple + orange).
  return { matches: false, relation: 'clash', deltaE: dE, hueDiff: hDiff };
}
