import { describe, expect, it, vi } from 'vitest';
import {
  buildUploadFileName,
  compressAndStripImage,
  computeFitDimensions,
  type ImagePipelineDeps,
} from '../lib/imageCompress';

describe('client-side image compression & EXIF stripping pipeline', () => {
  it('scales oversized dimensions proportionally while preserving small images', () => {
    expect(computeFitDimensions(4000, 3000, 1400)).toEqual({ width: 1400, height: 1050 });
    expect(computeFitDimensions(2000, 4000, 1400)).toEqual({ width: 700, height: 1400 });
    expect(computeFitDimensions(800, 600, 1400)).toEqual({ width: 800, height: 600 });
  });

  it('re-draws onto a fresh canvas to strip EXIF metadata, encodes WebP, and cleans up decoded bitmap', async () => {
    const drawSpy = vi.fn();
    const cleanupSpy = vi.fn();
    const createdCanvas = { width: 0, height: 0, getContext: () => ({ drawImage: vi.fn() }) } as unknown as HTMLCanvasElement;
    const toBlobSpy = vi.fn(async (_c: HTMLCanvasElement, mime: string) =>
      new Blob(['clean-webp-bytes'], { type: mime })
    );

    const deps: ImagePipelineDeps = {
      loadImage: async () => ({
        width: 2800,
        height: 2100,
        draw: drawSpy,
        cleanup: cleanupSpy,
      }),
      createCanvas: (w, h) => {
        createdCanvas.width = w;
        createdCanvas.height = h;
        return createdCanvas;
      },
      canvasToBlob: toBlobSpy,
      createPreviewUrl: () => 'blob:mock-preview',
    };

    const result = await compressAndStripImage(new Blob(['raw-exif-jpeg'], { type: 'image/jpeg' }), {
      maxDimension: 1400,
      quality: 0.85,
    }, deps);

    expect(result.width).toBe(1400);
    expect(result.height).toBe(1050);
    expect(result.mimeType).toBe('image/webp');
    expect(result.extension).toBe('webp');
    expect(result.previewUrl).toBe('blob:mock-preview');
    expect(drawSpy).toHaveBeenCalledTimes(1);
    expect(toBlobSpy).toHaveBeenCalledWith(createdCanvas, 'image/webp', 0.85);
    expect(cleanupSpy).toHaveBeenCalledTimes(1);
  });

  it('falls back cleanly to JPEG when WebP canvas encoding is unsupported', async () => {
    const toBlobSpy = vi.fn(async (_c: HTMLCanvasElement, mime: string) =>
      mime === 'image/webp'
        ? new Blob(['png-fallback'], { type: 'image/png' })
        : new Blob(['clean-jpeg'], { type: 'image/jpeg' })
    );

    const deps: ImagePipelineDeps = {
      loadImage: async () => ({
        width: 1000,
        height: 800,
        draw: vi.fn(),
        cleanup: vi.fn(),
      }),
      createCanvas: (w, h) => ({
        width: w,
        height: h,
        getContext: () => ({ drawImage: vi.fn() }),
      }) as unknown as HTMLCanvasElement,
      canvasToBlob: toBlobSpy,
      createPreviewUrl: () => 'blob:jpeg-preview',
    };

    const result = await compressAndStripImage(new Blob(['raw']), {}, deps);
    expect(result.mimeType).toBe('image/jpeg');
    expect(result.extension).toBe('jpg');
    expect(toBlobSpy).toHaveBeenCalledTimes(2);
  });

  it('sanitizes upload filenames cleanly', () => {
    expect(buildUploadFileName('IMG 2026 (Home)!!.HEIC', 'webp')).toBe('IMG-2026-Home-.webp');
    expect(buildUploadFileName('', 'jpg')).toBe('garment.jpg');
  });
});
