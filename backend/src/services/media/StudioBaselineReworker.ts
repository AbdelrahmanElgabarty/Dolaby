import sharp from 'sharp';
import { IPhotoReworker, PhotoTags, ReworkResult } from './IPhotoReworker';
import { extractPaletteFromImage } from './paletteExtractor';

const CANVAS_SIZE = 1024;
const INNER_MAX_SIZE = 860;
const THUMB_SIZE = 360;
const STUDIO_BG = { r: 244, g: 243, b: 239, alpha: 1 };

function colorDistance(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/** Frames an AI product shot without recolouring it, padding with the image's own background colour. */
export async function renderAiCanvas(input: Buffer): Promise<{ flatLayBuffer: Buffer; thumbnailBuffer: Buffer }> {
  const corner = await sharp(input).removeAlpha().extract({ left: 0, top: 0, width: 4, height: 4 }).raw().toBuffer();
  const background = { r: corner[0], g: corner[1], b: corner[2], alpha: 1 };
  const flatLayBuffer = await sharp(input)
    .resize({ width: CANVAS_SIZE, height: CANVAS_SIZE, fit: 'contain', background })
    .webp({ quality: 90 })
    .toBuffer();
  const thumbnailBuffer = await sharp(flatLayBuffer)
    .resize({ width: THUMB_SIZE, height: THUMB_SIZE, fit: 'cover' })
    .webp({ quality: 80 })
    .toBuffer();
  return { flatLayBuffer, thumbnailBuffer };
}

/**
 * Lightweight edge-seeded flood-fill cutout for uniform backgrounds (white walls, bedsheets, floors).
 * Runs in a few ms on <=860px buffers with zero extra ML dependencies.
 * Leaves busy/textured backgrounds untouched rather than eating into the garment.
 */
function applyBorderCutout(data: Buffer, width: number, height: number): void {
  if (width < 4 || height < 4) return;

  const sampleCoords: Array<[number, number]> = [
    [0, 0],
    [width - 1, 0],
    [0, height - 1],
    [width - 1, height - 1],
    [Math.floor(width / 2), 0],
    [Math.floor(width / 2), height - 1],
    [0, Math.floor(height / 2)],
    [width - 1, Math.floor(height / 2)],
  ];

  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  for (const [x, y] of sampleCoords) {
    const idx = (y * width + x) * 4;
    rs.push(data[idx]);
    gs.push(data[idx + 1]);
    bs.push(data[idx + 2]);
  }
  const bgR = median(rs);
  const bgG = median(gs);
  const bgB = median(bs);

  const uniformCount = sampleCoords.filter(([x, y]) => {
    const idx = (y * width + x) * 4;
    return colorDistance(data[idx], data[idx + 1], data[idx + 2], bgR, bgG, bgB) <= 38;
  }).length;
  if (uniformCount < 5) return;

  const totalPixels = width * height;
  const visited = new Uint8Array(totalPixels);
  const removed = new Uint8Array(totalPixels);
  const queue = new Int32Array(totalPixels);
  let head = 0;
  let tail = 0;
  let removedCount = 0;

  const hardThreshold = 36;
  const softThreshold = 52;

  const tryEnqueue = (x: number, y: number) => {
    const p = y * width + x;
    if (visited[p]) return;
    visited[p] = 1;
    const idx = p * 4;
    const dist = colorDistance(data[idx], data[idx + 1], data[idx + 2], bgR, bgG, bgB);
    if (dist <= hardThreshold) {
      queue[tail++] = p;
      removed[p] = 1;
      removedCount++;
    }
  };

  for (let x = 0; x < width; x++) {
    tryEnqueue(x, 0);
    tryEnqueue(x, height - 1);
  }
  for (let y = 1; y < height - 1; y++) {
    tryEnqueue(0, y);
    tryEnqueue(width - 1, y);
  }

  while (head < tail) {
    const p = queue[head++];
    const x = p % width;
    const y = (p - x) / width;
    if (x > 0) tryEnqueue(x - 1, y);
    if (x + 1 < width) tryEnqueue(x + 1, y);
    if (y > 0) tryEnqueue(x, y - 1);
    if (y + 1 < height) tryEnqueue(x, y + 1);
  }

  // Avoid erasing the subject when the garment closely matches the backdrop.
  if (removedCount === 0 || removedCount / totalPixels > 0.95) return;

  for (let p = 0; p < totalPixels; p++) {
    const idx = p * 4;
    if (removed[p]) {
      data[idx + 3] = 0;
      continue;
    }
    const x = p % width;
    const y = (p - x) / width;
    const nearRemoved =
      (x > 0 && removed[p - 1]) ||
      (x + 1 < width && removed[p + 1]) ||
      (y > 0 && removed[p - width]) ||
      (y + 1 < height && removed[p + width]);
    if (nearRemoved) {
      const dist = colorDistance(data[idx], data[idx + 1], data[idx + 2], bgR, bgG, bgB);
      if (dist < softThreshold) {
        const ratio = Math.max(0, Math.min(1, (dist - hardThreshold) / (softThreshold - hardThreshold)));
        data[idx + 3] = Math.round(data[idx + 3] * ratio);
      }
    }
  }
}

export async function renderStudioCanvas(input: Buffer, runCutout: boolean): Promise<{
  flatLayBuffer: Buffer;
  thumbnailBuffer: Buffer;
}> {
  const prepared = await sharp(input)
    .rotate()
    .resize({ width: INNER_MAX_SIZE, height: INNER_MAX_SIZE, fit: 'inside', withoutEnlargement: true })
    .normalise({ lower: 1, upper: 99 })
    .modulate({ brightness: 1.05, saturation: 1.06 })
    .sharpen({ sigma: 0.7 })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  // Skip border flood-fill when the image already has a transparent cutout from on-device AI.
  const { width, height } = prepared.info;
  const cornerAlphas = [
    prepared.data[3],
    prepared.data[(width - 1) * 4 + 3],
    prepared.data[((height - 1) * width) * 4 + 3],
    prepared.data[((height - 1) * width + (width - 1)) * 4 + 3],
  ];
  const alreadyCutOut = cornerAlphas.filter((a) => a < 100).length >= 2;

  if (runCutout && !alreadyCutOut) {
    applyBorderCutout(prepared.data, width, height);
  }

  let cutoutPng = await sharp(prepared.data, {
    raw: {
      width: prepared.info.width,
      height: prepared.info.height,
      channels: 4,
    },
  })
    .png()
    .toBuffer();

  // Trim excess transparent margins when cutout succeeded, falling back safely for flat images.
  if (runCutout) {
    try {
      const trimmed = await sharp(cutoutPng).trim({ threshold: 10 }).png().toBuffer();
      const meta = await sharp(trimmed).metadata();
      if ((meta.width ?? 0) >= 8 && (meta.height ?? 0) >= 8) {
        cutoutPng = trimmed;
      }
    } catch {
      // Keep untrimmed buffer if sharp trim declines a uniform canvas.
    }
  }

  const fitted = await sharp(cutoutPng)
    .resize({ width: INNER_MAX_SIZE, height: INNER_MAX_SIZE, fit: 'inside', withoutEnlargement: false })
    .png()
    .toBuffer();

  const flatLayBuffer = await sharp({
    create: {
      width: CANVAS_SIZE,
      height: CANVAS_SIZE,
      channels: 4,
      background: STUDIO_BG,
    },
  })
    .composite([{ input: fitted, gravity: 'center' }])
    .webp({ quality: 86 })
    .toBuffer();

  const thumbnailBuffer = await sharp(flatLayBuffer)
    .resize({ width: THUMB_SIZE, height: THUMB_SIZE, fit: 'cover' })
    .webp({ quality: 78 })
    .toBuffer();

  return { flatLayBuffer, thumbnailBuffer };
}

/**
 * Always-available $0 baseline photo reworker. Produces a clean, neutral studio flat-lay card
 * and thumbnail with lightweight border cutout and framing.
 */
export class StudioBaselineReworker implements IPhotoReworker {
  async rework(input: Buffer, _contentType: string): Promise<ReworkResult> {
    const { flatLayBuffer, thumbnailBuffer } = await renderStudioCanvas(input, true);
    const palette = await extractPaletteFromImage(flatLayBuffer).catch(() => null);
    const tags: PhotoTags = palette
      ? {
          primaryHex: palette.primaryHex,
          secondaryHex: palette.secondaryHex,
          colorTemperature: palette.colorTemperature,
        }
      : {};
    return {
      flatLayBuffer,
      flatLayContentType: 'image/webp',
      flatLayExtension: 'webp',
      thumbnailBuffer,
      thumbnailContentType: 'image/webp',
      thumbnailExtension: 'webp',
      tags,
      source: 'studio-fallback',
    };
  }
}
