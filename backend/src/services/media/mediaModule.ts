import { Clock } from '../../domain/Clock';
import { InMemoryPhotoJobRepository } from '../../repositories/implementations/InMemoryPhotoJobRepository';
import { PgQueryable } from '../../repositories/implementations/pg/PgClient';
import { PgPhotoJobRepository } from '../../repositories/implementations/pg/PgPhotoJobRepository';
import { IItemRepository } from '../../repositories/interfaces/IItemRepository';
import { IPhotoJobRepository } from '../../repositories/interfaces/IPhotoJobRepository';
import { ItemReferenceCleaner } from '../items/ItemReferenceCleaner';
import { GeminiPhotoReworker } from './GeminiPhotoReworker';
import { IImageStorage } from './IImageStorage';
import { InMemoryImageStorage } from './InMemoryImageStorage';
import { IPhotoReworker } from './IPhotoReworker';
import { PhotoJobWorker } from './PhotoJobWorker';
import { PhotoService } from './PhotoService';
import { r2ConfigFromEnv, R2ImageStorage } from './R2ImageStorage';

export interface MediaModuleOptions {
  items: IItemRepository;
  pg?: PgQueryable;
  clock?: Clock;
  storage?: IImageStorage;
  localMediaBaseUrl?: string;
  photoJobRepo?: IPhotoJobRepository;
  reworker?: IPhotoReworker;
  maxAttempts?: number;
  baseBackoffMs?: number;
  pollIntervalMs?: number;
}

export interface MediaModule {
  storage: IImageStorage;
  jobRepo: IPhotoJobRepository;
  reworker: IPhotoReworker;
  worker: PhotoJobWorker;
  photoService: PhotoService;
  cleaner: ItemReferenceCleaner;
}

export function createMediaModule(options: MediaModuleOptions): MediaModule {
  const r2Config = r2ConfigFromEnv();
  const storage =
    options.storage ??
    (r2Config ? new R2ImageStorage(r2Config) : new InMemoryImageStorage(options.localMediaBaseUrl));

  const jobRepo =
    options.photoJobRepo ??
    (options.pg
      ? new PgPhotoJobRepository(options.pg)
      : new InMemoryPhotoJobRepository());

  const reworker = options.reworker ?? new GeminiPhotoReworker();
  const worker = new PhotoJobWorker(jobRepo, options.items, storage, reworker, {
    clock: options.clock,
    maxAttempts: options.maxAttempts,
    baseBackoffMs: options.baseBackoffMs,
    pollIntervalMs: options.pollIntervalMs,
  });
  const photoService = new PhotoService(options.items, storage, jobRepo, worker);

  return {
    storage,
    jobRepo,
    reworker,
    worker,
    photoService,
    cleaner: photoService,
  };
}
