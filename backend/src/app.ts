import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { errorHandler } from './api/middleware/errorHandler';
import { createCorsMiddleware } from './api/middleware/cors';
import { ItemController } from './api/controllers/ItemController';
import { itemRoutes } from './api/routes/itemRoutes';
import { InMemoryItemRepository } from './repositories/implementations/InMemoryItemRepository';
import { ItemService } from './services/items/ItemService';
import { LaundryController } from './api/controllers/LaundryController';
import { laundryRoutes } from './api/routes/laundryRoutes';
import { InMemoryLoadRepository } from './repositories/implementations/InMemoryLoadRepository';
import { SqliteLoadRepository } from './repositories/implementations/SqliteLoadRepository';
import { initLoadSchema } from './repositories/implementations/sqlite/loadSchema';
import { ILoadRepository } from './repositories/interfaces/ILoadRepository';
import { LaundryService } from './services/laundry/LaundryService';
import { LoadSuggestionService } from './services/laundry/LoadSuggestionService';
import { SuggestedLoadsController } from './api/controllers/SuggestedLoadsController';
import { suggestedLoadsRoutes } from './api/routes/suggestedLoadsRoutes';
import { createIroningModule } from './services/ironing/ironingModule';
import { Clock } from './domain/Clock';
import { SystemClock } from './domain/Clock';
import {
  createRecurringModule,
  RecurringModule,
} from './services/recurring/recurringModule';
import Database from 'better-sqlite3';
import { SqliteItemRepository } from './repositories/implementations/SqliteItemRepository';
import { PgQueryable } from './repositories/implementations/pg/PgClient';
import { PgItemRepository } from './repositories/implementations/pg/PgItemRepository';
import { PgLoadRepository } from './repositories/implementations/pg/PgLoadRepository';
import fs from 'fs';
import path from 'path';
import { createOutfitModule } from './services/outfits/outfitModule';
import { createWearLogModule } from './services/wearlog/wearLogModule';
import { createAnalyticsModule } from './services/analytics/analyticsModule';
import { createAuthModule } from './services/auth/authModule';
import { createMediaModule } from './services/media/mediaModule';
import { redrawRoutes } from './api/routes/redrawRoutes';
import { RedrawService } from './services/media/RedrawService';
import { InMemoryImageStorage } from './services/media/InMemoryImageStorage';
import { IImageStorage } from './services/media/IImageStorage';
import { IPhotoReworker } from './services/media/IPhotoReworker';
import { IPhotoJobRepository } from './repositories/interfaces/IPhotoJobRepository';

export interface CreateAppOptions {
  clock?: Clock;
  recurring?: RecurringModule;
  db?: Database.Database;
  pg?: PgQueryable;
  enableRateLimit?: boolean;
  storage?: IImageStorage;
  photoJobRepo?: IPhotoJobRepository;
  photoReworker?: IPhotoReworker;
}

function createLoadRepository(db?: Database.Database, pg?: PgQueryable): ILoadRepository {
  if (pg) return new PgLoadRepository(pg);
  if (!db) return new InMemoryLoadRepository();
  initLoadSchema(db);
  return new SqliteLoadRepository(db);
}

// The pages sit next to backend/. The path differs by one level between `npm run dev`
// (src/) and `npm start` (dist/src/), so take whichever folder exists.
function frontendDir(): string {
  const candidates = [path.resolve(__dirname, '../../frontend'), path.resolve(__dirname, '../../../frontend')];
  return candidates.find((dir) => fs.existsSync(dir)) ?? candidates[0];
}

function webDistDir(): string | null {
  const candidates = [path.resolve(__dirname, '../../web/dist'), path.resolve(__dirname, '../../../web/dist')];
  return candidates.find((dir) => fs.existsSync(path.join(dir, 'index.html'))) ?? null;
}

function staticRootConfig(): { dir: string; isSpa: boolean } {
  if (process.env.NODE_ENV === 'production') {
    const dist = webDistDir();
    if (dist) return { dir: dist, isSpa: true };
  }
  return { dir: frontendDir(), isSpa: false };
}

const API_PATH_PREFIXES = [
  '/auth',
  '/items',
  '/outfits',
  '/wearlog',
  '/analytics',
  '/health',
  '/media',
  '/redraw',
  '/laundry',
  '/ironing',
  '/recurring-tasks',
  '/occurrences',
  '/reminders',
];

function isApiPath(pathname: string): boolean {
  return API_PATH_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export function createApp(options: CreateAppOptions = {}) {
  const app = express();
  if (process.env.NODE_ENV === 'production') {
    // Behind Render/Railway/reverse proxies so rate-limiting and secure cookies read client headers correctly.
    app.set('trust proxy', 1);
  }
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],
          scriptSrc: ["'self'"],
          connectSrc: ["'self'", 'https:'],
          workerSrc: ["'self'", 'blob:'],
          manifestSrc: ["'self'"],
        },
      },
    })
  );
  app.use(createCorsMiddleware(process.env.CORS_ORIGIN));
  app.use(cookieParser());
  app.use(express.json());
  const staticRoot = staticRootConfig();
  app.use(express.static(staticRoot.dir));

  const useRateLimit = options.enableRateLimit ?? process.env.NODE_ENV !== 'test';
  if (useRateLimit) {
    app.use(
      '/auth',
      rateLimit({
        windowMs: 15 * 60 * 1000,
        max: 60,
        standardHeaders: true,
        legacyHeaders: false,
      })
    );
  }

  // Auth: /auth and /health are public. Everything registered after this block needs a valid token.
  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret) {
    throw new Error('JWT_SECRET is not set. Copy .env.example to .env and set it.');
  }
  const auth = createAuthModule({
    secret: jwtSecret,
    db: options.db,
    pg: options.pg,
    hashRounds: Number(process.env.BCRYPT_ROUNDS) || undefined,
    clock: options.clock,
  });
  app.use('/auth', auth.router);

  // Wiring for items & media is initialized before auth so local dev InMemoryImageStorage
  // can serve /media/* images to <img> tags (which cannot send Authorization headers).
  const itemRepo = options.pg
    ? new PgItemRepository(options.pg)
    : options.db
      ? new SqliteItemRepository(options.db)
      : new InMemoryItemRepository();
  const itemService = new ItemService(itemRepo);
  const localMediaBaseUrl = process.env.LOCAL_MEDIA_BASE_URL ?? '/media';
  const media = createMediaModule({
    items: itemRepo,
    pg: options.pg,
    clock: options.clock,
    storage: options.storage,
    localMediaBaseUrl,
    photoJobRepo: options.photoJobRepo,
    reworker: options.photoReworker,
  });
  app.locals.mediaWorker = media.worker;

  if (media.storage instanceof InMemoryImageStorage) {
    const inMemoryStorage = media.storage;
    app.use('/media', async (req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        next();
        return;
      }
      let key: string;
      try {
        key = decodeURIComponent(req.path).replace(/^\/+/, '');
      } catch {
        res.status(400).end();
        return;
      }
      if (!key || key.includes('..') || key.includes('\0')) {
        res.status(400).end();
        return;
      }
      try {
        const bytes = await inMemoryStorage.get(key);
        if (!bytes) {
          res.status(404).end();
          return;
        }
        res.setHeader('Content-Type', inMemoryStorage.getContentType(key) ?? 'image/webp');
        res.setHeader('Cache-Control', 'public, max-age=86400');
        res.send(bytes);
      } catch (err) {
        next(err);
      }
    });
  }

  // Everything below needs a valid token. /health, /auth, and local /media stay public.
  app.get('/health', (_req, res) => res.json({ status: 'ok' }));
  // Picture handoff for the batch redraw. It has its own key, so it sits before user logins.
  if ('findAwaitingRedraw' in itemRepo) {
    const allowlistRaw = process.env.REDRAW_ALLOWLIST_EMAILS?.trim() ?? '';
    const allowlist = allowlistRaw
      ? new Set(
          allowlistRaw
            .split(',')
            .map((e) => e.trim().toLowerCase())
            .filter(Boolean)
        )
      : null;
    const isUserAllowed = allowlist
      ? async (userId: number) => {
          const user = await auth.userRepo.findById(userId);
          return user !== null && allowlist.has(user.email.trim().toLowerCase());
        }
      : undefined;
    const resolveAllowedUserIds = allowlist
      ? async () => {
          const ids: number[] = [];
          for (const email of allowlist) {
            const user = await auth.userRepo.findByEmail(email);
            if (user) ids.push(user.id);
          }
          return ids;
        }
      : undefined;
    app.use(
      '/redraw',
      redrawRoutes(
        new RedrawService(itemRepo, itemRepo, media.storage, media.jobRepo, isUserAllowed, resolveAllowedUserIds)
      )
    );
  }
  app.use(auth.authenticate);

  const photoRateLimiter = useRateLimit
    ? rateLimit({
        windowMs: 15 * 60 * 1000,
        max: 40,
        standardHeaders: true,
        legacyHeaders: false,
      })
    : undefined;
  app.use('/items', itemRoutes(new ItemController(itemService, media.photoService), { photoRateLimiter }));
  // Laundry and ironing are the only modules that change item status, via the state machine.
  // Ironing owns the care rules and the ironing queue that Laundry depends on.
  const ironing = createIroningModule({ items: itemService, pg: options.pg });
  const laundryService = new LaundryService(
    itemRepo,
    createLoadRepository(options.db, options.pg),
    itemService,
    ironing.careRules,
    ironing.queue
  );
  // Smart wash scheduling: read-only suggestions, mounted before /laundry so the paths cannot clash.
  app.use(
    '/laundry/suggested-loads',
    suggestedLoadsRoutes(new SuggestedLoadsController(new LoadSuggestionService(laundryService, ironing.careRules)))
  );
  app.use('/laundry', laundryRoutes(new LaundryController(laundryService)));
  app.use('/ironing', ironing.router);
  const outfits = createOutfitModule({ items: itemService, db: options.db, pg: options.pg });
  app.use('/outfits', outfits.router);
  const wearLog = createWearLogModule({
    items: itemService,
    outfits: outfits.service,
    clock: options.clock ?? new SystemClock(),
    db: options.db,
    pg: options.pg,
  });
  // Deleting an item also removes it from loads, outfits, wear logs, ironing queue, and media storage.
  for (const cleaner of [laundryService, outfits.service, wearLog.service, ironing.service, media.cleaner]) {
    itemService.registerCleaner(cleaner);
  }
  app.use('/wearlog', wearLog.router);
  const analytics = createAnalyticsModule({
    items: itemService,
    wearLogs: wearLog.service,
    clock: options.clock ?? new SystemClock(),
  });
  app.use('/analytics', analytics.router);

  const recurring =
    options.recurring ??
    createRecurringModule({
      clock: options.clock ?? new SystemClock(),
      pg: options.pg,
      db: options.db,
      enableDemoRoutes: false,
      intervalMs: 60 * 60 * 1000,
      logger: { error: (message, error) => console.error(message, error) },
    });
  app.use('/recurring-tasks', recurring.taskRouter);
  app.use('/occurrences', recurring.occurrenceRouter);
  app.use('/reminders', recurring.reminderRouter);

  if (staticRoot.isSpa) {
    const indexPath = path.join(staticRoot.dir, 'index.html');
    app.use((req, res, next) => {
      if ((req.method === 'GET' || req.method === 'HEAD') && !isApiPath(req.path)) {
        res.sendFile(indexPath);
        return;
      }
      next();
    });
  }

  app.use((_req, res) => {
    res.status(404).json({ error: { message: 'Not found' } });
  });
  app.use(errorHandler);
  return app;
}
