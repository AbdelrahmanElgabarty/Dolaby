import { newDb } from 'pg-mem';
import request from 'supertest';
import { createApp } from '../../src/app';
import { PgQueryable } from '../../src/repositories/implementations/pg/PgClient';
import { runPgMigrations } from '../../src/repositories/implementations/pg/migrations/001_init';
import { REFRESH_TTL_MS } from '../../src/services/auth/AuthService';
import { REFRESH_MAX_AGE_MS } from '../../src/api/controllers/AuthController';
import { FakeClock } from '../helpers/FakeClock';

function createTestPg(): PgQueryable {
  const db = newDb({ noAstCoverageCheck: true });
  const { Pool } = db.adapters.createPg();
  return new Pool() as unknown as PgQueryable;
}

describe('M3 Analytics, 365-day Refresh Sessions & CORS (E2E)', () => {
  const prevSecret = process.env.JWT_SECRET;
  const prevCors = process.env.CORS_ORIGIN;
  const prevSameSite = process.env.COOKIE_SAMESITE;

  beforeAll(() => {
    process.env.JWT_SECRET = 'test-secret-for-m3-e2e-suite';
  });

  afterEach(() => {
    if (prevCors === undefined) delete process.env.CORS_ORIGIN;
    else process.env.CORS_ORIGIN = prevCors;
    if (prevSameSite === undefined) delete process.env.COOKIE_SAMESITE;
    else process.env.COOKIE_SAMESITE = prevSameSite;
  });

  afterAll(() => {
    process.env.JWT_SECRET = prevSecret;
  });

  async function setupPgApp(clock: FakeClock) {
    const pg = createTestPg();
    await runPgMigrations(pg);
    return createApp({ pg, clock, enableRateLimit: false });
  }

  async function registerAndLogin(app: ReturnType<typeof createApp>, email: string) {
    await request(app)
      .post('/auth/register')
      .send({ email, password: 'password123', name: email })
      .expect(201);
    const res = await request(app)
      .post('/auth/login')
      .send({ email, password: 'password123' })
      .expect(200);
    return {
      token: res.body.token as string,
      cookies: res.headers['set-cookie'] as unknown as string[],
    };
  }

  it('requires authentication on GET /analytics/gaps', async () => {
    const app = await setupPgApp(new FakeClock(new Date('2026-11-06T12:00:00.000Z')));
    const res = await request(app).get('/analytics/gaps');
    expect(res.status).toBe(401);
  });

  it('returns gap analysis with strict per-user isolation across Postgres items and wear logs', async () => {
    const clock = new FakeClock(new Date('2026-11-06T12:00:00.000Z'));
    const app = await setupPgApp(clock);

    const userA = await registerAndLogin(app, 'alice@example.com');
    const userB = await registerAndLogin(app, 'bob@example.com');

    const aShirt = await request(app)
      .post('/items')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({
        name: 'Alice White Shirt',
        category: 'shirt',
        color: 'white',
        season: 'All Season',
        fabric: 'cotton',
        purchasePrice: 80,
      })
      .expect(201);

    await request(app)
      .post('/items')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({
        name: 'Alice Archived Jacket',
        category: 'jacket',
        color: 'red',
        season: 'Autumn',
        fabric: 'polyester',
        purchasePrice: 120,
        isArchived: true,
      })
      .expect(201);

    await request(app)
      .post('/wearlog')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ itemIds: [aShirt.body.id], wornOn: '2026-11-01' })
      .expect(201);

    await request(app)
      .post('/wearlog')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ itemIds: [aShirt.body.id], wornOn: '2026-11-05' })
      .expect(201);

    // Bob's expensive item & wear log must never bleed into Alice's report.
    const bCoat = await request(app)
      .post('/items')
      .set('Authorization', `Bearer ${userB.token}`)
      .send({
        name: 'Bob Coat',
        category: 'coat',
        color: 'black',
        season: 'Winter',
        fabric: 'wool',
        purchasePrice: 1000,
      })
      .expect(201);

    await request(app)
      .post('/wearlog')
      .set('Authorization', `Bearer ${userB.token}`)
      .send({ itemIds: [bCoat.body.id], wornOn: '2026-06-01' })
      .expect(201);

    const resA = await request(app)
      .get('/analytics/gaps')
      .set('Authorization', `Bearer ${userA.token}`)
      .expect(200);

    expect(resA.body.asOfDate).toBe('2026-11-06');
    expect(resA.body.staleThresholdDays).toBe(90);
    expect(resA.body.coverage.filledCells).toBe(12);
    expect(resA.body.coverage.hardGaps.length).toBe(84);
    expect(resA.body.outfitUnlocks.baselineOutfitCount).toBe(0);
    expect(resA.body.outfitUnlocks.recommendations.some((r: { id: string }) => r.id === 'black_trousers')).toBe(true);
    expect(resA.body.ownership.summary).toEqual({
      totalActiveItems: 1,
      archivedItems: 1,
      totalWardrobeValue: 80,
      averageCostPerWear: 40,
    });
    expect(resA.body.ownership.costPerWear.items).toHaveLength(1);
    expect(resA.body.ownership.costPerWear.items[0]).toMatchObject({
      itemId: aShirt.body.id,
      wearCount: 2,
      costPerWear: 40,
    });
    expect(resA.body.ownership.unwornAlerts).toEqual([]);

    const resB = await request(app)
      .get('/analytics/gaps')
      .set('Authorization', `Bearer ${userB.token}`)
      .expect(200);

    expect(resB.body.ownership.summary).toEqual({
      totalActiveItems: 1,
      archivedItems: 0,
      totalWardrobeValue: 1000,
      averageCostPerWear: 1000,
    });
    expect(resB.body.ownership.unwornAlerts).toHaveLength(1);
    expect(resB.body.ownership.unwornAlerts[0]).toMatchObject({
      itemId: bCoat.body.id,
      daysSinceLastWorn: 158,
      reasonKey: 'unworn.stale_days',
    });
  });

  it('sets a 365-day rolling refresh cookie, keeps multi-device sessions independent, and supports COOKIE_SAMESITE=none', async () => {
    expect(REFRESH_TTL_MS).toBe(365 * 24 * 60 * 60 * 1000);
    expect(REFRESH_MAX_AGE_MS).toBe(365 * 24 * 60 * 60 * 1000);

    const clock = new FakeClock(new Date('2026-11-06T12:00:00.000Z'));
    const app = await setupPgApp(clock);
    await request(app)
      .post('/auth/register')
      .send({ email: 'multi@example.com', password: 'password123', name: 'Multi' })
      .expect(201);

    const phone = await request(app)
      .post('/auth/login')
      .send({ email: 'multi@example.com', password: 'password123' })
      .expect(200);
    const phoneCookie = (phone.headers['set-cookie'] as unknown as string[])[0];

    expect(phoneCookie).toContain('HttpOnly');
    expect(phoneCookie).toContain('Max-Age=31536000');
    expect(phoneCookie).toContain('SameSite=Lax');

    const desktop = await request(app)
      .post('/auth/login')
      .send({ email: 'multi@example.com', password: 'password123' })
      .expect(200);
    const desktopCookie = (desktop.headers['set-cookie'] as unknown as string[])[0];

    // Advance 200 days: phone token is still valid and rolls forward another 365 days.
    clock.advanceDays(200);
    const phoneRefresh = await request(app)
      .post('/auth/refresh')
      .set('Cookie', [phoneCookie])
      .expect(200);
    const rotatedPhoneCookie = (phoneRefresh.headers['set-cookie'] as unknown as string[])[0];
    expect(rotatedPhoneCookie).toContain('Max-Age=31536000');

    // Logging out phone only revokes phone's cookie; desktop remains signed in.
    await request(app).post('/auth/logout').set('Cookie', [rotatedPhoneCookie]).expect(200);
    await request(app).post('/auth/refresh').set('Cookie', [rotatedPhoneCookie]).expect(401);
    await request(app).post('/auth/refresh').set('Cookie', [desktopCookie]).expect(200);

    // Cross-origin deployment cookie mode.
    process.env.COOKIE_SAMESITE = 'none';
    const crossOriginLogin = await request(app)
      .post('/auth/login')
      .send({ email: 'multi@example.com', password: 'password123' })
      .expect(200);
    const crossOriginCookie = (crossOriginLogin.headers['set-cookie'] as unknown as string[])[0];
    expect(crossOriginCookie).toContain('SameSite=None');
    expect(crossOriginCookie).toContain('Secure');
    expect(crossOriginCookie).toContain('Max-Age=31536000');
  });

  it('enforces configurable CORS_ORIGIN with credentials and preflight handling', async () => {
    process.env.CORS_ORIGIN = 'https://dolaby.vercel.app, http://localhost:5173/';
    const app = await setupPgApp(new FakeClock(new Date('2026-11-06T12:00:00.000Z')));

    const preflightAllowed = await request(app)
      .options('/analytics/gaps')
      .set('Origin', 'https://dolaby.vercel.app')
      .expect(204);
    expect(preflightAllowed.headers['access-control-allow-origin']).toBe('https://dolaby.vercel.app');
    expect(preflightAllowed.headers['access-control-allow-credentials']).toBe('true');
    expect(preflightAllowed.headers.vary).toContain('Origin');

    const healthLocal = await request(app)
      .get('/health')
      .set('Origin', 'http://localhost:5173')
      .expect(200);
    expect(healthLocal.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(healthLocal.headers['access-control-allow-credentials']).toBe('true');

    const preflightBlocked = await request(app)
      .options('/analytics/gaps')
      .set('Origin', 'https://evil.example.com')
      .expect(403);
    expect(preflightBlocked.headers['access-control-allow-origin']).toBeUndefined();
  });
});
