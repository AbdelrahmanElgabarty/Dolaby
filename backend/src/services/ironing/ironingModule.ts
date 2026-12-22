import { Router } from 'express';
import { IroningController } from '../../api/controllers/IroningController';
import { ironingRoutes } from '../../api/routes/ironingRoutes';
import { IIroningQueueRepository } from '../../repositories/interfaces/IIroningQueueRepository';
import { InMemoryIroningQueueRepository } from '../../repositories/implementations/InMemoryIroningQueueRepository';
import { PgQueryable } from '../../repositories/implementations/pg/PgClient';
import { PgIroningQueueRepository } from '../../repositories/implementations/pg/PgIroningQueueRepository';
import { ItemService } from '../items/ItemService';
import { CareRules, IroningQueue } from '../laundry/ports';
import { FabricCareRules } from './FabricCareRules';
import { IroningService } from './IroningService';

export interface IroningModule {
  router: Router; // GET /ironing and POST /ironing/items/:itemId/ironed
  careRules: CareRules; // what Laundry asks: does this fabric need ironing?
  queue: IroningQueue; // what Laundry calls to hand an item over
  service: IroningService;
}

// Wires care rules -> service -> controller -> routes for the Ironing module.
export function createIroningModule({
  items,
  pg,
  queueRepo,
}: {
  items: ItemService;
  pg?: PgQueryable;
  queueRepo?: IIroningQueueRepository;
}): IroningModule {
  const careRules = new FabricCareRules();
  const repo = queueRepo ?? (pg ? new PgIroningQueueRepository(pg) : new InMemoryIroningQueueRepository());
  const service = new IroningService(items, items, careRules, repo);
  return {
    router: ironingRoutes(new IroningController(service)),
    careRules,
    queue: service,
    service,
  };
}