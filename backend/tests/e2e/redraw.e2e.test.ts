import sharp from 'sharp';
import request from 'supertest';
import { createApp } from '../../src/app';
import { InMemoryImageStorage } from '../../src/services/media/InMemoryImageStorage';
import { PhotoJobWorker } from '../../src/services/media/PhotoJobWorker';
import { authedAgent } from '../helpers/auth';

const KEY = 'redraw-test-key-that-is-long-enough-0001';
const auth = { Authorization: `Bearer ${KEY}` };

const picture = (r: number, g: number, b: number) =>
  sharp({ create: { width: 90, height: 120, channels: 3, background: { r, g, b } } })
    .png()
    .toBuffer();

async function setup() {
  process.env.REDRAW_KEY = KEY;
  const storage = new InMemoryImageStorage('https://images.example.test');
  const app = createApp({ storage, enableRateLimit: false });
  const worker = app.locals.mediaWorker as PhotoJobWorker;
  const api = await authedAgent(app);
  const created = await api
    .post('/items')
    .send({ name: 'Jacket', category: 'top', color: 'brown', season: 'All Season', fabric: 'cotton' })
    .expect(201);
  const id = created.body.id as number;
  await api
    .post(`/items/${id}/photo`)
    .attach('photo', await picture(20, 80, 140), 'cutout.png')
    .attach('source', await picture(120, 90, 60), 'real.png')
    .expect(202);
  await worker.trigger();
  const item = async () => (await api.get(`/items/${id}`).expect(200)).body;
  const queue = async () => (await request(app).get('/redraw').set(auth).expect(200)).body.items;
  return { app, api, storage, worker, id, item, queue };
}

afterEach(() => {
  delete process.env.REDRAW_KEY;
});

describe('redraw handoff', () => {
  it('rejects a missing or wrong key, and is off when no key is set', async () => {
    const { app } = await setup();
    await request(app).get('/redraw').expect(401);
    await request(app).get('/redraw').set('Authorization', 'Bearer nope').expect(401);
    delete process.env.REDRAW_KEY;
    await request(app).get('/redraw').set(auth).expect(404);
  });

  it('hands out the real photo, swaps only the picture, and can undo it', async () => {
    const { app, id, item, queue, storage } = await setup();
    const before = await item();

    const [waiting] = await queue();
    expect(waiting).toEqual({ id, photo: before.originalPhotoUrl });

    // The handed-out photo is the real one (brownish), not the cutout (blue).
    const bytes = await storage.get(storage.keyFromUrl(waiting.photo)!);
    const { data } = await sharp(bytes!).raw().toBuffer({ resolveWithObject: true });
    expect(data[0]).toBeGreaterThan(data[2]);

    await request(app)
      .post(`/redraw/${id}`)
      .set(auth)
      .field('photo', waiting.photo)
      .attach('image', await picture(255, 255, 255), 'redrawn.png')
      .expect(200);

    const after = await item();
    expect(after.photoUrl).toContain('/redrawn-');
    expect(after.thumbnailUrl).not.toBe(before.thumbnailUrl);
    expect({ ...after, photoUrl: before.photoUrl, thumbnailUrl: before.thumbnailUrl }).toEqual(before);
    expect(await queue()).toEqual([]);

    await request(app).post(`/redraw/${id}/undo`).set(auth).expect(200);
    const undone = await item();
    const pixels = async (url: string) => storage.get(storage.keyFromUrl(url)!);
    expect(await pixels(undone.photoUrl)).toEqual(await pixels(before.photoUrl));
    expect(await queue()).toEqual([]);
  });

  it('does not hand the agent an address the user typed in', async () => {
    const { api, queue } = await setup();
    await api
      .post('/items')
      .send({
        name: 'x', category: 'top', color: 'x', season: 'x', fabric: 'x',
        originalPhotoUrl: 'https://elsewhere.test/a.png',
        photoStatus: 'ready',
      })
      .expect(201);
    expect(await queue()).toHaveLength(1);
  });

  it('refuses a picture made from a photo that has since been replaced', async () => {
    const { app, api, worker, id, item, queue } = await setup();
    const [waiting] = await queue();
    await api.post(`/items/${id}/photo`).attach('photo', await picture(9, 9, 9), 'new.png').expect(202);
    await worker.trigger();
    const before = await item();

    await request(app)
      .post(`/redraw/${id}`)
      .set(auth)
      .field('photo', waiting.photo)
      .attach('image', await picture(255, 255, 255), 'redrawn.png')
      .expect(409);
    expect(await item()).toEqual(before);
  });

  it('lets a bad result be skipped, and leaves no files behind when the item is deleted', async () => {
    const { app, api, id, queue, storage } = await setup();
    await request(app).post(`/redraw/${id}/skip`).set(auth).expect(200);
    expect(await queue()).toEqual([]);
    await api.delete(`/items/${id}`).expect(200);
    expect(storage.keys()).toEqual([]);
  });
});
