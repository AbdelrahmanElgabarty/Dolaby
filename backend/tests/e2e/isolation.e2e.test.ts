import sharp from 'sharp';
import request from 'supertest';
import { createApp } from '../../src/app';
import { InMemoryImageStorage } from '../../src/services/media/InMemoryImageStorage';
import { PhotoJobWorker } from '../../src/services/media/PhotoJobWorker';
import { authedAgent } from '../helpers/auth';

// One user (the owner) fills every module; a second user (the intruder) tries to reach all of it.

const picture = () =>
  sharp({ create: { width: 90, height: 120, channels: 3, background: { r: 10, g: 20, b: 30 } } })
    .png()
    .toBuffer();

const shirt = { name: 'Secret shirt', category: 'top', color: 'white', season: 'All Season', fabric: 'cotton' };

async function setup() {
  const storage = new InMemoryImageStorage('https://images.example.test');
  const app = createApp({ storage, enableRateLimit: false });
  const worker = app.locals.mediaWorker as PhotoJobWorker;
  const owner = await authedAgent(app, 'owner@example.test');
  const intruder = await authedAgent(app, 'intruder@example.test');

  const item = async (body: object = shirt) => (await owner.post('/items').send(body).expect(201)).body.id as number;
  const id = await item();
  await owner.post(`/items/${id}/photo`).attach('photo', await picture(), 'a.png').expect(202);
  await worker.trigger();

  return { app, storage, worker, owner, intruder, id, item };
}

const denied = (status: number) => expect([403, 404]).toContain(status);

describe('one user cannot reach another user’s data', () => {
  it('refuses every protected route without a login', async () => {
    const app = createApp({ enableRateLimit: false });
    const paths = [
      '/items', '/items/1', '/outfits', '/outfits/suggestions', '/wearlog', '/wearlog/stats', '/analytics/gaps',
      '/laundry/dirty-items', '/laundry/loads', '/laundry/suggested-loads', '/ironing', '/recurring-tasks',
      '/occurrences', '/reminders', '/auth/me', '/auth/passkeys',
    ];
    for (const path of paths) {
      const res = await request(app).get(path);
      expect([path, res.status]).toEqual([path, 401]);
    }
  });

  it('items and photos: read, edit, status, photo and delete', async () => {
    const { owner, intruder, id } = await setup();
    const before = (await owner.get(`/items/${id}`).expect(200)).body;

    denied((await intruder.get(`/items/${id}`)).status);
    denied((await intruder.patch(`/items/${id}`).send({ name: 'mine now' })).status);
    denied((await intruder.patch(`/items/${id}/status`).send({ status: 'dirty' })).status);
    denied((await intruder.post(`/items/${id}/photo`).attach('photo', await picture(), 'x.png')).status);
    denied((await intruder.delete(`/items/${id}`)).status);

    expect((await intruder.get('/items?includeArchived=true').expect(200)).body).toEqual([]);
    expect((await owner.get(`/items/${id}`).expect(200)).body).toEqual(before);
  });

  it('laundry and ironing', async () => {
    const { owner, intruder, id } = await setup();
    denied((await intruder.post(`/laundry/items/${id}/dirty`)).status);
    await owner.post(`/laundry/items/${id}/dirty`).expect(200);
    denied((await intruder.post('/laundry/loads').send({ itemIds: [id] })).status);
    const load = (await owner.post('/laundry/loads').send({ itemIds: [id] }).expect(201)).body.id;
    denied((await intruder.post(`/laundry/loads/${load}/advance`)).status);
    denied((await intruder.delete(`/laundry/loads/${load}/items/${id}`)).status);
    denied((await intruder.post(`/ironing/items/${id}/ironed`)).status);

    for (const path of ['/laundry/loads', '/laundry/dirty-items', '/ironing']) {
      expect((await intruder.get(path).expect(200)).body).toEqual([]);
    }
  });

  it('outfits, wear log and statistics', async () => {
    const { owner, intruder, id } = await setup();
    denied((await intruder.post('/outfits').send({ name: 'x', itemIds: [id] })).status);
    denied((await intruder.post('/wearlog').send({ itemIds: [id] })).status);
    const outfit = (await owner.post('/outfits').send({ name: 'mine', itemIds: [id] }).expect(201)).body.id;
    denied((await intruder.post('/wearlog').send({ outfitId: outfit })).status);
    await owner.post('/wearlog').send({ itemIds: [id] }).expect(201);

    expect((await intruder.get('/outfits').expect(200)).body).toEqual([]);
    expect((await intruder.get('/wearlog').expect(200)).body).toEqual([]);
    for (const path of ['/wearlog/stats', '/analytics/gaps', '/outfits/suggestions?occasion=casual&season=summer']) {
      expect(JSON.stringify((await intruder.get(path)).body)).not.toContain('Secret shirt');
    }
  });

  it('recurring tasks, occurrences and reminders', async () => {
    const { owner, intruder } = await setup();
    const task = (await owner.post('/recurring-tasks').send({ title: 'Secret chore', dayOfWeek: 'MONDAY' }).expect(201))
      .body.id;
    const [occurrence] = (await owner.get('/occurrences').expect(200)).body;
    const [reminder] = (await owner.get('/reminders').expect(200)).body;

    denied((await intruder.delete(`/recurring-tasks/${task}`)).status);
    denied((await intruder.post(`/occurrences/${occurrence.id}/complete`)).status);
    denied((await intruder.post(`/reminders/${reminder.id}/read`)).status);
    denied((await intruder.post('/recurring-tasks/run-check')).status);

    for (const path of ['/recurring-tasks', '/occurrences', '/reminders']) {
      expect((await intruder.get(path).expect(200)).body).toEqual([]);
    }
  });

  it('a login token cannot use the redraw handoff', async () => {
    process.env.REDRAW_KEY = 'k'.repeat(40);
    const { intruder } = await setup();
    await intruder.get('/redraw').expect(401);
    delete process.env.REDRAW_KEY;
  });

  it('cannot delete another user’s picture by pointing an own item at it', async () => {
    const { owner, intruder, storage, id } = await setup();
    const theirs = (await owner.get(`/items/${id}`).expect(200)).body.thumbnailUrl as string;
    const mine = (await intruder.post('/items').send({ ...shirt, thumbnailUrl: theirs }).expect(201)).body.id;
    await intruder.delete(`/items/${mine}`).expect(200);
    expect(await storage.get(storage.keyFromUrl(theirs)!)).not.toBeNull();
  });

  it('F2: changing password revokes other devices’ refresh tokens while refreshing the current one', async () => {
    const app = createApp({ enableRateLimit: false });
    const email = 'f2user@example.test';
    const password = 'Password123';
    const nextPassword = 'NewPassword456';

    await request(app).post('/auth/register').send({ email, password }).expect(201);

    const deviceA = request.agent(app);
    const deviceB = request.agent(app);
    const loginA = await deviceA.post('/auth/login').send({ email, password }).expect(200);
    await deviceB.post('/auth/login').send({ email, password }).expect(200);

    await deviceA
      .patch('/auth/me')
      .set('Authorization', `Bearer ${loginA.body.token}`)
      .send({ currentPassword: password, newPassword: nextPassword })
      .expect(200);

    // Other device's refresh token must be revoked.
    await deviceB.post('/auth/refresh').expect(401);
    // Device that changed the password gets a fresh valid refresh cookie.
    await deviceA.post('/auth/refresh').expect(200);
  });

  it('F3: throttles repeated wrong login attempts per account', async () => {
    const app = createApp({ enableRateLimit: false });
    const email = 'f3user@example.test';
    const password = 'Password123';

    await request(app).post('/auth/register').send({ email, password }).expect(201);

    for (let i = 0; i < 5; i++) {
      await request(app).post('/auth/login').send({ email, password: 'WrongPassword1' }).expect(401);
    }

    // Even the correct password is temporarily locked out after 5 failures.
    await request(app).post('/auth/login').send({ email, password }).expect(429);
  });

  it('F4: REDRAW_ALLOWLIST_EMAILS restricts the redraw queue to allow-listed accounts', async () => {
    const prevKey = process.env.REDRAW_KEY;
    const prevAllow = process.env.REDRAW_ALLOWLIST_EMAILS;
    process.env.REDRAW_KEY = 'k'.repeat(40);
    process.env.REDRAW_ALLOWLIST_EMAILS = 'owner@example.test';
    try {
      const { app, intruder, worker, id } = await setup();
      const intruderItem = (await intruder.post('/items').send(shirt).expect(201)).body.id as number;
      await intruder.post(`/items/${intruderItem}/photo`).attach('photo', await picture(), 'b.png').expect(202);
      await worker.trigger();

      const res = await request(app)
        .get('/redraw')
        .set('Authorization', `Bearer ${process.env.REDRAW_KEY}`)
        .expect(200);
      const ids = (res.body.items as Array<{ id: number }>).map((item) => item.id);
      expect(ids).toContain(id);
      expect(ids).not.toContain(intruderItem);
    } finally {
      if (prevKey === undefined) delete process.env.REDRAW_KEY;
      else process.env.REDRAW_KEY = prevKey;
      if (prevAllow === undefined) delete process.env.REDRAW_ALLOWLIST_EMAILS;
      else process.env.REDRAW_ALLOWLIST_EMAILS = prevAllow;
    }
  });

  it('F4: >10 blocked waiting items with lower IDs do not starve allow-listed users', async () => {
    const prevKey = process.env.REDRAW_KEY;
    const prevAllow = process.env.REDRAW_ALLOWLIST_EMAILS;
    process.env.REDRAW_KEY = 'k'.repeat(40);
    process.env.REDRAW_ALLOWLIST_EMAILS = 'allowed@example.test';
    try {
      const { app, intruder, worker } = await setup();
      const blockedIds: number[] = [];
      for (let i = 0; i < 12; i++) {
        const blockedId = (await intruder.post('/items').send(shirt).expect(201)).body.id as number;
        await intruder.post(`/items/${blockedId}/photo`).attach('photo', await picture(), `blocked-${i}.png`).expect(202);
        blockedIds.push(blockedId);
      }
      await worker.trigger();

      const allowed = await authedAgent(app, 'allowed@example.test');
      const allowedId = (await allowed.post('/items').send(shirt).expect(201)).body.id as number;
      await allowed.post(`/items/${allowedId}/photo`).attach('photo', await picture(), 'allowed.png').expect(202);
      await worker.trigger();

      const res = await request(app)
        .get('/redraw')
        .set('Authorization', `Bearer ${process.env.REDRAW_KEY}`)
        .expect(200);
      const ids = (res.body.items as Array<{ id: number }>).map((item) => item.id);
      expect(ids).toContain(allowedId);
      for (const blockedId of blockedIds) {
        expect(ids).not.toContain(blockedId);
      }
    } finally {
      if (prevKey === undefined) delete process.env.REDRAW_KEY;
      else process.env.REDRAW_KEY = prevKey;
      if (prevAllow === undefined) delete process.env.REDRAW_ALLOWLIST_EMAILS;
      else process.env.REDRAW_ALLOWLIST_EMAILS = prevAllow;
    }
  });
});
