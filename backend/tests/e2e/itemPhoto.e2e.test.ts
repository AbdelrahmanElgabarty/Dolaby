import { newDb } from 'pg-mem';
import sharp from 'sharp';
import request from 'supertest';
import { createApp } from '../../src/app';
import { InMemoryPhotoJobRepository } from '../../src/repositories/implementations/InMemoryPhotoJobRepository';
import { runPgMigrations } from '../../src/repositories/implementations/pg/migrations/001_init';
import { PgQueryable } from '../../src/repositories/implementations/pg/PgClient';
import { PgPhotoJobRepository } from '../../src/repositories/implementations/pg/PgPhotoJobRepository';
import { InMemoryImageStorage } from '../../src/services/media/InMemoryImageStorage';
import { IPhotoReworker } from '../../src/services/media/IPhotoReworker';
import { MAX_PHOTO_BYTES } from '../../src/services/media/imageValidation';
import { PhotoJobWorker } from '../../src/services/media/PhotoJobWorker';
import { authedAgent } from '../helpers/auth';

async function makeExifJpeg(): Promise<Buffer> {
  const shirt = await sharp({
    create: { width: 80, height: 100, channels: 3, background: { r: 20, g: 80, b: 140 } },
  })
    .png()
    .toBuffer();

  return sharp({
    create: { width: 160, height: 160, channels: 3, background: { r: 255, g: 255, b: 255 } },
  })
    .composite([{ input: shirt, left: 40, top: 30 }])
    .jpeg({ quality: 90 })
    .withMetadata({
      exif: {
        IFD0: { Make: 'SecretCam' },
        IFD3: {
          GPSLatitudeRef: 'N',
          GPSLatitude: '30/1 1/1 1/1',
          GPSLongitudeRef: 'E',
          GPSLongitude: '31/1 1/1 1/1',
        },
      },
    })
    .toBuffer();
}

function createTestPg(): PgQueryable {
  const db = newDb({ noAstCoverageCheck: true });
  const { Pool } = db.adapters.createPg();
  return new Pool() as unknown as PgQueryable;
}

function suite(
  label: string,
  setup: () => Promise<{
    app: ReturnType<typeof createApp>;
    storage: InMemoryImageStorage;
    jobRepo: InMemoryPhotoJobRepository | PgPhotoJobRepository;
  }>
) {
  describe(`POST /items/:id/photo & cleanup (E2E, ${label})`, () => {
    it('enqueues upload in <500ms, strips EXIF, processes flat-lay + thumbnail, and deletes all objects on item delete', async () => {
      const { app, storage, jobRepo } = await setup();
      const api = await authedAgent(app);
      const other = await authedAgent(app);

      const created = await api
        .post('/items')
        .send({
          name: 'Oxford Shirt',
          category: 'top',
          color: 'blue',
          season: 'All Season',
          fabric: 'cotton',
        })
        .expect(201);
      const itemId = created.body.id as number;

      // Reject unauthenticated, missing file, spoofed JPEG, oversized file, and other user's item.
      await request(app).post(`/items/${itemId}/photo`).expect(401);
      await api.post(`/items/${itemId}/photo`).expect(400);
      await api
        .post(`/items/${itemId}/photo`)
        .attach('photo', Buffer.from('not-an-image-at-all'), 'fake.jpg')
        .expect(400);
      await api
        .post(`/items/${itemId}/photo`)
        .attach('photo', Buffer.alloc(MAX_PHOTO_BYTES + 1, 0), 'huge.jpg')
        .expect(413);

      const jpegWithExif = await makeExifJpeg();
      await other
        .post(`/items/${itemId}/photo`)
        .attach('photo', jpegWithExif, 'shirt.jpg')
        .expect(404);

      // Valid upload returns 202 promptly with photoStatus='processing'
      const start = Date.now();
      const uploadRes = await api
        .post(`/items/${itemId}/photo`)
        .attach('photo', jpegWithExif, 'shirt.jpg')
        .expect(202);
      const elapsedMs = Date.now() - start;

      expect(elapsedMs).toBeLessThan(500);
      expect(uploadRes.body.photoStatus).toBe('processing');
      expect(uploadRes.body.originalPhotoUrl).toMatch(/^https:\/\//);
      expect(uploadRes.body.jobId).toBeGreaterThan(0);

      // Verify stored original had EXIF/GPS stripped
      const origKey = storage.keyFromUrl(uploadRes.body.originalPhotoUrl)!;
      const storedOriginal = await storage.get(origKey);
      expect(storedOriginal).not.toBeNull();
      const meta = await sharp(storedOriginal!).metadata();
      expect(meta.exif).toBeUndefined();
      expect(meta.format).toBe('webp');

      // Wait for async worker triggered by upload to settle
      const worker = app.locals.mediaWorker as PhotoJobWorker;
      await worker.trigger();

      const itemRes = await api.get(`/items/${itemId}`).expect(200);
      expect(itemRes.body.photoStatus).toBe('ready');
      expect(itemRes.body.originalPhotoUrl).toBeTruthy();
      expect(itemRes.body.photoUrl).toBeTruthy();
      expect(itemRes.body.thumbnailUrl).toBeTruthy();
      expect(itemRes.body.subCategory).toBe('oxford-shirt');
      expect(storage.keys()).toHaveLength(3);

      // Re-upload cleans up previous objects so orphans don't accumulate
      const secondUpload = await api
        .post(`/items/${itemId}/photo`)
        .attach('photo', jpegWithExif, 'shirt2.jpg')
        .expect(202);
      await worker.trigger();
      expect(secondUpload.body.originalPhotoUrl).not.toBe(uploadRes.body.originalPhotoUrl);
      expect(storage.keys()).toHaveLength(3);

      // Deleting the item removes original, flat-lay, thumbnail, and job rows
      await api.delete(`/items/${itemId}`).expect(200);
      expect(storage.keys()).toEqual([]);
      expect(await jobRepo.findByItem(itemId)).toEqual([]);
    });
  });
}

const fastFakeReworker: IPhotoReworker = {
  rework: async (input) => ({
    flatLayBuffer: input,
    flatLayContentType: 'image/webp',
    flatLayExtension: 'webp',
    thumbnailBuffer: input,
    thumbnailContentType: 'image/webp',
    thumbnailExtension: 'webp',
    tags: { subCategory: 'oxford-shirt' },
    source: 'studio-fallback',
  }),
};

suite('in memory', async () => {
  const storage = new InMemoryImageStorage();
  const jobRepo = new InMemoryPhotoJobRepository();
  const app = createApp({ storage, photoJobRepo: jobRepo, photoReworker: fastFakeReworker });
  return { app, storage, jobRepo };
});

suite('pg-mem Postgres', async () => {
  const pg = createTestPg();
  await runPgMigrations(pg);
  const storage = new InMemoryImageStorage();
  const jobRepo = new PgPhotoJobRepository(pg);
  const app = createApp({ pg, storage, photoJobRepo: jobRepo, photoReworker: fastFakeReworker });
  return { app, storage, jobRepo };
});

describe('POST /items/:id/photo rate limiting', () => {
  it('attaches rate-limit headers when enableRateLimit is true', async () => {
    const storage = new InMemoryImageStorage();
    const app = createApp({
      storage,
      photoReworker: fastFakeReworker,
      enableRateLimit: true,
    });
    const api = await authedAgent(app);
    const created = await api
      .post('/items')
      .send({ name: 'Tee', category: 'top', color: 'white', season: 'Summer', fabric: 'cotton' })
      .expect(201);

    const res = await api
      .post(`/items/${created.body.id}/photo`)
      .attach('photo', Buffer.from('not-image'), 'bad.jpg')
      .expect(400);

    expect(res.headers['ratelimit-limit']).toBe('40');
    const worker = app.locals.mediaWorker as PhotoJobWorker;
    await worker.trigger();
  });
});
