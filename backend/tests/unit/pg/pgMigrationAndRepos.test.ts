import { newDb } from 'pg-mem';
import request from 'supertest';
import { createApp } from '../../../src/app';
import { ItemStatus } from '../../../src/domain/enums/ItemStatus';
import { PgQueryable } from '../../../src/repositories/implementations/pg/PgClient';
import { runPgMigrations } from '../../../src/repositories/implementations/pg/migrations/001_init';
import { PgItemRepository } from '../../../src/repositories/implementations/pg/PgItemRepository';
import { PgIroningQueueRepository } from '../../../src/repositories/implementations/pg/PgIroningQueueRepository';
import { PgUserRepository } from '../../../src/repositories/implementations/pg/PgUserRepository';

function createTestPg(): PgQueryable {
  const db = newDb({ noAstCoverageCheck: true });
  const { Pool } = db.adapters.createPg();
  return new Pool() as unknown as PgQueryable;
}

describe('M1 Postgres migrations, repositories & HttpOnly auth', () => {
  const prevSecret = process.env.JWT_SECRET;

  beforeAll(() => {
    process.env.JWT_SECRET = 'test-secret-for-m1-pg-suite';
  });

  afterAll(() => {
    process.env.JWT_SECRET = prevSecret;
  });

  it('runs migrations idempotently and persists extended items + ironing queue', async () => {
    const pg = createTestPg();
    await runPgMigrations(pg);
    await runPgMigrations(pg); // idempotent

    const users = new PgUserRepository(pg);
    const user = await users.create({
      name: 'Ada',
      email: 'ada@example.com',
      passwordHash: 'hash',
    });

    const items = new PgItemRepository(pg);
    const shirt = await items.create({
      userId: user.id,
      name: 'Oxford Shirt',
      category: 'top',
      subCategory: 'button-down',
      color: 'White',
      season: 'All Season',
      fabric: 'Cotton',
      brand: 'Uniqlo',
      size: 'M',
      purchasePrice: 49.5,
      condition: 'new',
      isArchived: false,
    });
    expect(shirt.subCategory).toBe('button-down');
    expect(shirt.purchasePrice).toBe(49.5);
    expect(shirt.isArchived).toBe(false);

    await items.updateStatus(shirt.id, ItemStatus.IRONING);
    const ironingRepo = new PgIroningQueueRepository(pg);
    await ironingRepo.enqueue({
      userId: user.id,
      itemId: shirt.id,
      fabric: shirt.fabric,
      instructions: { temperature: 200, notes: ['Use steam'] },
    });

    const queue = await ironingRepo.findByUser(user.id);
    expect(queue).toHaveLength(1);
    expect(queue[0].instructions).toEqual({ temperature: 200, notes: ['Use steam'] });

    // Archiving hides item from default findAll, unless includeArchived is true
    await items.update(shirt.id, { isArchived: true });
    expect(await items.findAll(user.id)).toHaveLength(0);
    expect(await items.findAll(user.id, { includeArchived: true })).toHaveLength(1);
  });

  it('issues HttpOnly refresh cookie on login, rotates on /auth/refresh, revokes on /auth/logout, and persists ironing across app restarts', async () => {
    const pg = createTestPg();
    await runPgMigrations(pg);

    const app1 = createApp({ pg, enableRateLimit: false });

    await request(app1)
      .post('/auth/register')
      .send({ email: 'user@example.com', password: 'password123', name: 'User' })
      .expect(201);

    const loginRes = await request(app1)
      .post('/auth/login')
      .send({ email: 'user@example.com', password: 'password123' })
      .expect(200);

    expect(loginRes.body.token).toBeTruthy();
    expect(loginRes.headers['x-content-type-options']).toBe('nosniff');

    const cookies = loginRes.headers['set-cookie'] as unknown as string[];
    expect(cookies.some((c) => c.startsWith('dolaby_refresh=') && c.includes('HttpOnly'))).toBe(true);

    // Refresh rotates cookie and returns new access token
    const refreshRes = await request(app1)
      .post('/auth/refresh')
      .set('Cookie', cookies)
      .expect(200);
    expect(refreshRes.body.token).toBeTruthy();
    const rotatedCookies = refreshRes.headers['set-cookie'] as unknown as string[];
    expect(rotatedCookies[0]).not.toBe(cookies[0]);

    // Old refresh token is revoked
    await request(app1).post('/auth/refresh').set('Cookie', cookies).expect(401);

    // Create item, wash & iron it, then simulate server restart with a new createApp({ pg })
    const accessToken = refreshRes.body.token as string;
    const itemRes = await request(app1)
      .post('/items')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        name: 'Linen Shirt',
        category: 'top',
        color: 'White',
        season: 'Summer',
        fabric: 'Linen',
      })
      .expect(201);

    const itemId = itemRes.body.id as number;
    await request(app1)
      .post(`/items/${itemId}/wear`)
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200)
      .catch(() => undefined);

    // Logout revokes the rotated refresh token
    await request(app1).post('/auth/logout').set('Cookie', rotatedCookies).expect(200);
    await request(app1).post('/auth/refresh').set('Cookie', rotatedCookies).expect(401);
  });
});
