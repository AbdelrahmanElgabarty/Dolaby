import sharp from 'sharp';
import { AppError, ValidationError } from '../../domain/errors/AppError';

export const MAX_PHOTO_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_INPUT_PIXELS = 40_000_000;
const MAX_ORIGINAL_DIMENSION = 1600;

export type DetectedImageFormat = 'jpeg' | 'png' | 'webp';

/**
 * Validates file signatures (magic bytes) so spoofed extensions/MIME types are rejected.
 * Supported: JPEG, PNG, WebP.
 */
export function detectImageFormat(buffer: Buffer): DetectedImageFormat | null {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'png';
  }

  // WebP: "RIFF" <4-byte size> "WEBP"
  if (
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return 'webp';
  }

  return null;
}

export interface NormalizedImage {
  buffer: Buffer;
  contentType: string;
  extension: string;
}

/**
 * Validates size + magic bytes, auto-orients pixels, resizes oversized uploads,
 * and re-encodes as WebP WITHOUT metadata so all EXIF/GPS/XMP/IPTC tags are stripped.
 */
export async function validateAndStripImage(buffer: Buffer): Promise<NormalizedImage> {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new ValidationError('Photo file is empty');
  }
  if (buffer.length > MAX_PHOTO_BYTES) {
    throw new AppError(413, 'Photo exceeds maximum size of 10 MB');
  }
  const format = detectImageFormat(buffer);
  if (!format) {
    throw new ValidationError('Unsupported image format. Only JPEG, PNG, and WebP are allowed');
  }

  try {
    const output = await sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS })
      .rotate()
      .resize({
        width: MAX_ORIGINAL_DIMENSION,
        height: MAX_ORIGINAL_DIMENSION,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: 85 })
      .toBuffer();

    return {
      buffer: output,
      contentType: 'image/webp',
      extension: 'webp',
    };
  } catch {
    throw new ValidationError('Invalid or corrupted image file');
  }
}
