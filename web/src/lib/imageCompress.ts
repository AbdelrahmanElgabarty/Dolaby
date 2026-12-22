export interface CompressedImage {
  blob: Blob;
  width: number;
  height: number;
  mimeType: string;
  extension: string;
  previewUrl: string;
}

export interface CompressOptions {
  maxDimension?: number;
  quality?: number;
  preferredMimeType?: 'image/webp' | 'image/jpeg';
}

export interface ImagePipelineDeps {
  loadImage: (file: Blob) => Promise<{ width: number; height: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; cleanup: () => void }>;
  createCanvas: (width: number, height: number) => HTMLCanvasElement;
  canvasToBlob: (canvas: HTMLCanvasElement, mimeType: string, quality: number) => Promise<Blob | null>;
  createPreviewUrl: (blob: Blob) => string;
}

export function computeFitDimensions(
  width: number,
  height: number,
  maxDimension: number
): { width: number; height: number } {
  if (width <= 0 || height <= 0) return { width: 1, height: 1 };
  const largest = Math.max(width, height);
  if (largest <= maxDimension) return { width: Math.round(width), height: Math.round(height) };
  const scale = maxDimension / largest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

const defaultDeps: ImagePipelineDeps = {
  async loadImage(file: Blob) {
    if (typeof createImageBitmap === 'function') {
      try {
        const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
        return {
          width: bitmap.width,
          height: bitmap.height,
          draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
          cleanup: () => bitmap.close(),
        };
      } catch {
        // Fallback to HTMLImageElement below
      }
    }

    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Failed to decode image'));
        el.src = objectUrl;
      });
      return {
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
        cleanup: () => URL.revokeObjectURL(objectUrl),
      };
    } catch (err) {
      URL.revokeObjectURL(objectUrl);
      throw err;
    }
  },
  createCanvas(width: number, height: number) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  },
  canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number) {
    return new Promise<Blob | null>((resolve) => {
      canvas.toBlob((blob) => resolve(blob), mimeType, quality);
    });
  },
  createPreviewUrl(blob: Blob) {
    return URL.createObjectURL(blob);
  },
};

/**
 * Re-draws the photo onto a clean HTML5 canvas, resizes to fit maxDimension,
 * and re-encodes as WebP (with JPEG fallback). Canvas re-encoding strips all
 * EXIF, GPS location, camera model, XMP, and IPTC metadata before upload.
 */
export async function compressAndStripImage(
  file: Blob,
  options: CompressOptions = {},
  deps: ImagePipelineDeps = defaultDeps
): Promise<CompressedImage> {
  const maxDimension = options.maxDimension ?? 1400;
  const quality = options.quality ?? 0.84;
  const preferredMimeType = options.preferredMimeType ?? 'image/webp';

  const decoded = await deps.loadImage(file);
  try {
    const target = computeFitDimensions(decoded.width, decoded.height, maxDimension);
    const canvas = deps.createCanvas(target.width, target.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context unavailable');
    }

    ctx.drawImage = ctx.drawImage.bind(ctx);
    decoded.draw(ctx, target.width, target.height);

    let blob = await deps.canvasToBlob(canvas, preferredMimeType, quality);
    let mimeType: string = preferredMimeType;

    if (!blob || (blob.type && blob.type !== preferredMimeType)) {
      const fallbackMime = preferredMimeType === 'image/webp' ? 'image/jpeg' : 'image/webp';
      const fallbackBlob = await deps.canvasToBlob(canvas, fallbackMime, quality);
      if (fallbackBlob) {
        blob = fallbackBlob;
        mimeType = fallbackBlob.type || fallbackMime;
      } else if (blob && blob.type) {
        mimeType = blob.type;
      }
    }

    if (!blob) {
      throw new Error('Image re-encoding failed');
    }

    const finalMime = blob.type || mimeType;
    const extension = finalMime === 'image/png' ? 'png' : finalMime === 'image/jpeg' ? 'jpg' : 'webp';

    return {
      blob,
      width: target.width,
      height: target.height,
      mimeType: finalMime,
      extension,
      previewUrl: deps.createPreviewUrl(blob),
    };
  } finally {
    decoded.cleanup();
  }
}

export function buildUploadFileName(baseName: string, extension: string): string {
  const safeBase = baseName
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .slice(0, 40);
  return `${safeBase || 'garment'}.${extension}`;
}

export const ACCEPTED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

const ACCEPTED_IMAGE_EXT_RE = /\.(jpe?g|png|webp)$/i;

export function filterAcceptedImageFiles(input: ArrayLike<File>): {
  accepted: File[];
  rejectedCount: number;
} {
  const accepted: File[] = [];
  let rejectedCount = 0;

  for (let i = 0; i < input.length; i += 1) {
    const file = input[i];
    if (!file) continue;
    const type = (file.type || '').trim().toLowerCase();
    const isValidMime = ACCEPTED_IMAGE_MIME_TYPES.has(type);
    const isValidFallbackExt = type === '' && ACCEPTED_IMAGE_EXT_RE.test(file.name || '');

    if (isValidMime || isValidFallbackExt) {
      accepted.push(file);
    } else {
      rejectedCount += 1;
    }
  }

  return { accepted, rejectedCount };
}
