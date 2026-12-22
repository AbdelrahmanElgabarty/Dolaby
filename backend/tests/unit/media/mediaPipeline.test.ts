import sharp from 'sharp';
import {
  DeleteObjectsCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { newDb } from 'pg-mem';
import { FakeClock } from '../../helpers/FakeClock';
import { ItemStatus } from '../../../src/domain/enums/ItemStatus';
import { AppError, ValidationError } from '../../../src/domain/errors/AppError';
import { InMemoryItemRepository } from '../../../src/repositories/implementations/InMemoryItemRepository';
import { InMemoryPhotoJobRepository } from '../../../src/repositories/implementations/InMemoryPhotoJobRepository';
import { PgQueryable } from '../../../src/repositories/implementations/pg/PgClient';
import { runPgMigrations } from '../../../src/repositories/implementations/pg/migrations/001_init';
import { PgItemRepository } from '../../../src/repositories/implementations/pg/PgItemRepository';
import { PgPhotoJobRepository } from '../../../src/repositories/implementations/pg/PgPhotoJobRepository';
import { PgUserRepository } from '../../../src/repositories/implementations/pg/PgUserRepository';
import { GeminiPhotoReworker } from '../../../src/services/media/GeminiPhotoReworker';
import {
  detectImageFormat,
  MAX_PHOTO_BYTES,
  validateAndStripImage,
} from '../../../src/services/media/imageValidation';
import { InMemoryImageStorage } from '../../../src/services/media/InMemoryImageStorage';
import { IPhotoReworker } from '../../../src/services/media/IPhotoReworker';
import { PhotoJobWorker } from '../../../src/services/media/PhotoJobWorker';
import { R2ImageStorage } from '../../../src/services/media/R2ImageStorage';
import { StudioBaselineReworker } from '../../../src/services/media/StudioBaselineReworker';

async function makeGarmentJpeg(withExif = false): Promise<Buffer> {
  // White backdrop with a solid navy shirt-like square in the center.
  const base = sharp({
    create: { width: 200, height: 200, channels: 3, background: { r: 255, g: 255, b: 255 } },
  }).composite([
    {
      input: await sharp({
        create: { width: 100, height: 120, channels: 3, background: { r: 30, g: 50, b: 120 } },
      })
        .png()
        .toBuffer(),
      left: 50,
      top: 40,
    },
  ]);

  if (withExif) {
    return base
      .jpeg({ quality: 90 })
      .withMetadata({
        exif: {
          IFD0: {
            Make: 'PhoneCam',
            Model: 'TrackerX',
          },
          IFD3: {
            GPSLatitudeRef: 'N',
            GPSLatitude: '30/1 2/1 3/1',
            GPSLongitudeRef: 'E',
            GPSLongitude: '31/1 14/1 5/1',
          },
        },
      })
      .toBuffer();
  }
  return base.jpeg({ quality: 90 }).toBuffer();
}

function createTestPg(): PgQueryable {
  const db = newDb({ noAstCoverageCheck: true });
  const { Pool } = db.adapters.createPg();
  return new Pool() as unknown as PgQueryable;
}

describe('M2 media pipeline unit tests', () => {
  describe('imageValidation (magic bytes + EXIF/GPS strip)', () => {
    it('accepts valid JPEG, PNG, and WebP signatures and rejects spoofed or invalid buffers', async () => {
      const jpeg = await makeGarmentJpeg(false);
      const png = await sharp(jpeg).png().toBuffer();
      const webp = await sharp(jpeg).webp().toBuffer();

      expect(detectImageFormat(jpeg)).toBe('jpeg');
      expect(detectImageFormat(png)).toBe('png');
      expect(detectImageFormat(webp)).toBe('webp');

      expect(detectImageFormat(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeNull();
      expect(detectImageFormat(Buffer.from('GIF89a..........'))).toBeNull();
      expect(detectImageFormat(Buffer.from('not really a jpeg file'))).toBeNull();
      expect(detectImageFormat(Buffer.from([0xff, 0xd8, 0xff]))).toBeNull();

      await expect(validateAndStripImage(Buffer.from('fake jpeg payload!'))).rejects.toBeInstanceOf(
        ValidationError
      );
      await expect(
        validateAndStripImage(Buffer.alloc(MAX_PHOTO_BYTES + 1, 0xff))
      ).rejects.toMatchObject({ statusCode: 413 } as Partial<AppError>);
    });

    it('strips EXIF/GPS metadata and re-encodes as WebP', async () => {
      const withExif = await makeGarmentJpeg(true);
      const beforeMeta = await sharp(withExif).metadata();
      expect(beforeMeta.exif).toBeDefined();

      const stripped = await validateAndStripImage(withExif);
      expect(stripped.contentType).toBe('image/webp');
      expect(stripped.extension).toBe('webp');

      const afterMeta = await sharp(stripped.buffer).metadata();
      expect(afterMeta.exif).toBeUndefined();
      expect(afterMeta.xmp).toBeUndefined();
      expect(afterMeta.iptc).toBeUndefined();
      expect(afterMeta.format).toBe('webp');
    });
  });

  describe('R2ImageStorage', () => {
    it('wraps S3Client commands for put, get, deleteMany, and ignores foreign URLs', async () => {
      const send = jest.fn();
      const storage = new R2ImageStorage(
        {
          accountId: 'acc123',
          accessKeyId: 'key',
          secretAccessKey: 'secret',
          bucket: 'dolaby-media',
          publicBaseUrl: 'https://media.dolaby.app/',
        },
        { send } as unknown as S3Client
      );

      send.mockResolvedValueOnce({});
      const stored = await storage.put('/users/1/items/2/orig.webp', Buffer.from('abc'), 'image/webp');
      expect(stored).toEqual({
        key: 'users/1/items/2/orig.webp',
        url: 'https://media.dolaby.app/users/1/items/2/orig.webp',
      });
      expect(send.mock.calls[0][0]).toBeInstanceOf(PutObjectCommand);
      expect(send.mock.calls[0][0].input).toMatchObject({
        Bucket: 'dolaby-media',
        Key: 'users/1/items/2/orig.webp',
        ContentType: 'image/webp',
      });

      send.mockResolvedValueOnce({
        Body: { transformToByteArray: async () => new Uint8Array([1, 2, 3]) },
      });
      const fetched = await storage.get('users/1/items/2/orig.webp');
      expect(fetched).toEqual(Buffer.from([1, 2, 3]));
      expect(send.mock.calls[1][0]).toBeInstanceOf(GetObjectCommand);

      send.mockRejectedValueOnce({ name: 'NoSuchKey', $metadata: { httpStatusCode: 404 } });
      expect(await storage.get('missing.webp')).toBeNull();

      send.mockResolvedValueOnce({});
      await storage.deleteMany(['a.webp', 'b.webp', 'a.webp', '']);
      expect(send.mock.calls[3][0]).toBeInstanceOf(DeleteObjectsCommand);
      expect(send.mock.calls[3][0].input.Delete.Objects).toEqual([
        { Key: 'a.webp' },
        { Key: 'b.webp' },
      ]);

      expect(storage.keyFromUrl('https://media.dolaby.app/users/1/items/2/orig.webp?v=1')).toBe(
        'users/1/items/2/orig.webp'
      );
      expect(storage.keyFromUrl('https://other.example.com/photo.png')).toBeNull();
    });
  });

  describe('StudioBaselineReworker & GeminiPhotoReworker', () => {
    it('renders a 1024x1024 studio flat-lay card and 360x360 thumbnail for free baseline', async () => {
      const input = await makeGarmentJpeg(false);
      const reworker = new StudioBaselineReworker();
      const result = await reworker.rework(input, 'image/jpeg');

      expect(result.source).toBe('studio-fallback');
      const flatMeta = await sharp(result.flatLayBuffer).metadata();
      const thumbMeta = await sharp(result.thumbnailBuffer).metadata();
      expect(flatMeta).toMatchObject({ width: 1024, height: 1024, format: 'webp' });
      expect(thumbMeta).toMatchObject({ width: 360, height: 360, format: 'webp' });
    });

    it('falls back to studio baseline when GEMINI_API_KEY is absent', async () => {
      const input = await makeGarmentJpeg(false);
      const fetchFn = jest.fn();
      const reworker = new GeminiPhotoReworker({ apiKey: '', fetchFn });
      const result = await reworker.rework(input, 'image/webp');

      expect(fetchFn).not.toHaveBeenCalled();
      expect(result.source).toBe('studio-fallback');
      expect(result.fallbackReason).toMatch(/GEMINI_API_KEY/i);
      expect(result.flatLayBuffer.length).toBeGreaterThan(0);
      expect(result.thumbnailBuffer.length).toBeGreaterThan(0);
    });

    it('falls back gracefully on Gemini 429 quota error and activates cooldown', async () => {
      const input = await makeGarmentJpeg(false);
      let currentTime = 1_000_000;
      const fetchFn = jest.fn().mockResolvedValue({
        ok: false,
        status: 429,
        json: async () => ({}),
      });

      const reworker = new GeminiPhotoReworker({
        apiKey: 'secret-test-key',
        fetchFn,
        cooldownMs: 60_000,
        now: () => currentTime,
      });

      const first = await reworker.rework(input, 'image/webp');
      expect(first.source).toBe('studio-fallback');
      expect(first.fallbackReason).toMatch(/429|quota/i);
      expect(fetchFn).toHaveBeenCalledTimes(1);
      // Key goes in header, never query string.
      const [calledUrl, calledInit] = fetchFn.mock.calls[0];
      expect(String(calledUrl)).not.toContain('secret-test-key');
      expect((calledInit.headers as Record<string, string>)['x-goog-api-key']).toBe('secret-test-key');

      // Second call within cooldown skips Gemini entirely.
      const second = await reworker.rework(input, 'image/webp');
      expect(second.source).toBe('studio-fallback');
      expect(second.fallbackReason).toMatch(/cooldown/i);
      expect(fetchFn).toHaveBeenCalledTimes(1);
    });

    it('keeps Gemini vision auto-tags when image generation hits quota fallback', async () => {
      const input = await makeGarmentJpeg(false);
      const fetchFn = jest
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        category: 'top',
                        subCategory: 'oxford-shirt',
                        color: 'navy',
                        fabric: 'cotton',
                        season: 'All Season',
                      }),
                    },
                  ],
                },
              },
            ],
          }),
        })
        .mockResolvedValueOnce({
          ok: false,
          status: 429,
          json: async () => ({}),
        });

      const reworker = new GeminiPhotoReworker({ apiKey: 'test-key', fetchFn });
      const result = await reworker.rework(input, 'image/webp');

      expect(result.source).toBe('studio-fallback');
      expect(result.tags).toEqual({
        category: 'top',
        subCategory: 'oxford-shirt',
        color: 'navy',
        fabric: 'cotton',
        season: 'All Season',
      });
    });

    it('returns source="gemini" when both vision and image generation succeed', async () => {
      const input = await makeGarmentJpeg(false);
      const aiPng = await makeGarmentJpeg(false);
      const fetchFn = jest
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({
            candidates: [
              {
                content: {
                  parts: [{ text: '{"category":"top","color":"navy"}' }],
                },
              },
            ],
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({
            candidates: [
              {
                content: {
                  parts: [{ inlineData: { mimeType: 'image/jpeg', data: aiPng.toString('base64') } }],
                },
              },
            ],
          }),
        });

      const reworker = new GeminiPhotoReworker({ apiKey: 'test-key', fetchFn });
      const result = await reworker.rework(input, 'image/webp');

      expect(result.source).toBe('gemini');
      expect(result.tags).toEqual({ category: 'top', color: 'navy' });
      const meta = await sharp(result.flatLayBuffer).metadata();
      expect(meta).toMatchObject({ width: 1024, height: 1024, format: 'webp' });
    });
  });

  describe('PhotoJobWorker retries, backoff, tag rules & orphan cleanup', () => {
    it('retries with exponential backoff and marks item failed after maxAttempts', async () => {
      const clock = new FakeClock(new Date('2026-12-22T12:00:00Z'));
      const items = new InMemoryItemRepository();
      const jobs = new InMemoryPhotoJobRepository();
      const storage = new InMemoryImageStorage();

      const item = await items.create({
        userId: 1,
        name: 'Tee',
        category: 'top',
        color: 'white',
        season: 'Summer',
        fabric: 'cotton',
        photoStatus: 'processing',
      });
      await storage.put('orig.webp', Buffer.from('bytes'), 'image/webp');
      const job = await jobs.enqueue({ itemId: item.id, userId: 1, originalKey: 'orig.webp' }, clock.now());

      const failingReworker: IPhotoReworker = {
        rework: jest.fn().mockRejectedValue(new Error('transient error')),
      };
      const worker = new PhotoJobWorker(jobs, items, storage, failingReworker, {
        clock,
        maxAttempts: 3,
        baseBackoffMs: 1000,
      });

      // Attempt 1 fails -> backoff 1000ms
      await worker.processNext();
      let current = await jobs.findById(job.id);
      expect(current).toMatchObject({ status: 'pending', attempts: 1 });
      expect(current!.nextAttemptAt!.getTime()).toBe(clock.now().getTime() + 1000);

      // Too early -> not claimed
      expect(await worker.processNext()).toBe(false);

      // Attempt 2 fails -> backoff 2000ms
      clock.set(new Date(clock.now().getTime() + 1000));
      await worker.processNext();
      current = await jobs.findById(job.id);
      expect(current).toMatchObject({ status: 'pending', attempts: 2 });
      expect(current!.nextAttemptAt!.getTime()).toBe(clock.now().getTime() + 2000);

      // Attempt 3 fails -> permanent failure
      clock.set(new Date(clock.now().getTime() + 2000));
      await worker.processNext();
      current = await jobs.findById(job.id);
      expect(current).toMatchObject({ status: 'failed', attempts: 3, lastError: 'transient error' });
      expect(await items.findById(item.id)).toMatchObject({
        photoStatus: 'failed',
        photoError: 'transient error',
      });
    });

    it('fills missing/placeholder tags without overwriting user-entered or laundry-locked values', async () => {
      const items = new InMemoryItemRepository();
      const jobs = new InMemoryPhotoJobRepository();
      const storage = new InMemoryImageStorage();

      const item = await items.create({
        userId: 1,
        name: 'Shirt',
        category: 'top',
        color: 'unknown',
        season: 'unknown',
        fabric: 'unknown',
        photoStatus: 'processing',
      });
      await items.updateStatus(item.id, ItemStatus.WASHING);
      await storage.put('orig.webp', Buffer.from('bytes'), 'image/webp');
      await jobs.enqueue({ itemId: item.id, userId: 1, originalKey: 'orig.webp' });

      const reworker: IPhotoReworker = {
        rework: async () => ({
          flatLayBuffer: Buffer.from('flat'),
          flatLayContentType: 'image/webp',
          flatLayExtension: 'webp',
          thumbnailBuffer: Buffer.from('thumb'),
          thumbnailContentType: 'image/webp',
          thumbnailExtension: 'webp',
          tags: {
            category: 'outerwear', // should NOT overwrite 'top'
            subCategory: 'button-down', // should fill empty subCategory
            color: 'navy', // laundry-locked while WASHING
            fabric: 'linen', // laundry-locked while WASHING
            season: 'Summer', // placeholder 'unknown' should be replaced
          },
          source: 'gemini',
        }),
      };

      const worker = new PhotoJobWorker(jobs, items, storage, reworker);
      await worker.drain();

      const updated = await items.findById(item.id);
      expect(updated).toMatchObject({
        category: 'top',
        subCategory: 'button-down',
        color: 'unknown',
        fabric: 'unknown',
        season: 'Summer',
        photoStatus: 'ready',
      });
    });

    it('deletes newly uploaded derived objects if the item is deleted mid-rework', async () => {
      const items = new InMemoryItemRepository();
      const jobs = new InMemoryPhotoJobRepository();
      const storage = new InMemoryImageStorage();

      const item = await items.create({
        userId: 1,
        name: 'Jacket',
        category: 'outerwear',
        color: 'black',
        season: 'Winter',
        fabric: 'wool',
        photoStatus: 'processing',
      });
      await storage.put('orig.webp', Buffer.from('bytes'), 'image/webp');
      await jobs.enqueue({ itemId: item.id, userId: 1, originalKey: 'orig.webp' });

      const reworker: IPhotoReworker = {
        rework: async () => {
          // Simulate user deleting item while AI rework is running.
          await items.delete(item.id);
          return {
            flatLayBuffer: Buffer.from('flat'),
            flatLayContentType: 'image/webp',
            flatLayExtension: 'webp',
            thumbnailBuffer: Buffer.from('thumb'),
            thumbnailContentType: 'image/webp',
            thumbnailExtension: 'webp',
            tags: {},
            source: 'studio-fallback',
          };
        },
      };

      const worker = new PhotoJobWorker(jobs, items, storage, reworker);
      await worker.drain();

      expect(storage.keys()).toEqual(['orig.webp']);
    });
  });

  describe('PgPhotoJobRepository (pg-mem)', () => {
    it('runs migration 002 idempotently and supports enqueue, claimNext, retry backoff, completion, and deleteByItem', async () => {
      const pg = createTestPg();
      await runPgMigrations(pg);
      await runPgMigrations(pg);

      const user = await new PgUserRepository(pg).create({
        name: 'Ada',
        email: 'ada-m2@example.com',
        passwordHash: 'hash',
      });
      const item = await new PgItemRepository(pg).create({
        userId: user.id,
        name: 'Coat',
        category: 'outerwear',
        color: 'beige',
        season: 'Winter',
        fabric: 'wool',
      });

      const repo = new PgPhotoJobRepository(pg);
      const t0 = new Date('2026-12-22T12:00:00Z');
      const enqueued = await repo.enqueue(
        { itemId: item.id, userId: user.id, originalKey: 'users/1/items/1/orig.webp' },
        t0
      );
      expect(enqueued.status).toBe('pending');
      expect(enqueued.originalKey).toBe('users/1/items/1/orig.webp');

      const claimed = await repo.claimNext(t0);
      expect(claimed?.id).toBe(enqueued.id);
      expect(claimed?.status).toBe('processing');

      const retryAt = new Date(t0.getTime() + 5000);
      await repo.scheduleRetry(enqueued.id, 1, retryAt, 'timeout', t0);
      expect(await repo.claimNext(new Date(t0.getTime() + 1000))).toBeNull();

      const reclaimed = await repo.claimNext(retryAt);
      expect(reclaimed?.id).toBe(enqueued.id);
      expect(reclaimed?.attempts).toBe(1);

      await repo.markCompleted(enqueued.id, retryAt);
      const done = await repo.findById(enqueued.id);
      expect(done?.status).toBe('completed');

      expect(await repo.findByItem(item.id)).toHaveLength(1);
      await repo.deleteByItem(item.id);
      expect(await repo.findByItem(item.id)).toHaveLength(0);
    });
  });
});
