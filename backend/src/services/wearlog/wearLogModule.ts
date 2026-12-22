import Database from 'better-sqlite3';
import { Router } from 'express';
import { WearLogController } from '../../api/controllers/WearLogController';
import { wearLogRoutes } from '../../api/routes/wearLogRoutes';
import { Clock } from '../../domain/Clock';
import { InMemoryWearLogRepository } from '../../repositories/implementations/InMemoryWearLogRepository';
import { PgQueryable } from '../../repositories/implementations/pg/PgClient';
import { PgWearLogRepository } from '../../repositories/implementations/pg/PgWearLogRepository';
import { SqliteWearLogRepository } from '../../repositories/implementations/SqliteWearLogRepository';
import { initWearLogSchema } from '../../repositories/implementations/sqlite/wearLogSchema';
import { IWearLogRepository } from '../../repositories/interfaces/IWearLogRepository';
import { IWearItemReader } from './IWearItemReader';
import { IWearOutfitReader } from './IWearOutfitReader';
import { WearLogService } from './WearLogService';

export interface WearLogModuleOptions {
  items: IWearItemReader;
  outfits: IWearOutfitReader;
  clock: Clock;
  db?: Database.Database;
  pg?: PgQueryable;
}

// Postgres > SQLite > InMemory.
function createRepository(db?: Database.Database, pg?: PgQueryable): IWearLogRepository {
  if (pg) {
    return new PgWearLogRepository(pg);
  }
  if (!db) {
    return new InMemoryWearLogRepository();
  }
  initWearLogSchema(db);
  return new SqliteWearLogRepository(db);
}

// Wires repository -> service -> controller -> routes for the Wear Log module.
export function createWearLogModule({ items, outfits, clock, db, pg }: WearLogModuleOptions) {
  const service = new WearLogService(items, createRepository(db, pg), clock, outfits);
  return { router: wearLogRoutes(new WearLogController(service)), service };
}

export function createWearLogRouter(options: WearLogModuleOptions): Router {
  return createWearLogModule(options).router;
}