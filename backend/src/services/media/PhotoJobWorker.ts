import { Clock, SystemClock } from '../../domain/Clock';
import { Item } from '../../domain/entities/Item';
import { ItemStatus } from '../../domain/enums/ItemStatus';
import { IItemRepository, ItemPatch } from '../../repositories/interfaces/IItemRepository';
import { IPhotoJobRepository } from '../../repositories/interfaces/IPhotoJobRepository';
import { IImageStorage } from './IImageStorage';
import { IPhotoReworker, PhotoTags } from './IPhotoReworker';

const PLACEHOLDER_VALUES = new Set(['unknown', 'unspecified', 'other', 'tbd', 'n/a', 'none']);

function isPlaceholder(value: string | undefined): boolean {
  if (!value) return true;
  return PLACEHOLDER_VALUES.has(value.trim().toLowerCase());
}

function buildTagPatch(item: Item, tags: PhotoTags): ItemPatch {
  const patch: ItemPatch = {};
  const canEditLaundryLocked = item.status === ItemStatus.CLEAN || item.status === ItemStatus.DIRTY;

  if (!item.subCategory && tags.subCategory) {
    patch.subCategory = tags.subCategory;
  }
  if (isPlaceholder(item.category) && tags.category) {
    patch.category = tags.category;
  }
  if (isPlaceholder(item.season) && tags.season) {
    patch.season = tags.season;
  }
  if (canEditLaundryLocked && tags.color) {
    // Auto-update color from Gemini Vision if the user left it placeholder/default.
    if (isPlaceholder(item.color)) {
      patch.color = tags.color;
    }
  }
  if (canEditLaundryLocked && isPlaceholder(item.fabric) && tags.fabric) {
    patch.fabric = tags.fabric;
  }
  // Visual palette & AI style attributes always refresh from the latest analyzed photo.
  if (tags.primaryHex) {
    patch.primaryHex = tags.primaryHex;
  }
  if (tags.secondaryHex) {
    patch.secondaryHex = tags.secondaryHex;
  }
  if (tags.colorTemperature) {
    patch.colorTemperature = tags.colorTemperature;
  }
  if (tags.pattern) {
    patch.pattern = tags.pattern;
  }
  if (tags.fit) {
    patch.fit = tags.fit;
  }
  if (typeof tags.formality === 'number') {
    patch.formality = tags.formality;
  }
  if (tags.styleVibe) {
    patch.styleVibe = tags.styleVibe;
  }
  return patch;
}

export interface PhotoJobWorkerOptions {
  maxAttempts?: number;
  baseBackoffMs?: number;
  pollIntervalMs?: number;
  clock?: Clock;
  logger?: { error: (message: string, err?: unknown) => void };
}

export class PhotoJobWorker {
  private readonly maxAttempts: number;
  private readonly baseBackoffMs: number;
  private readonly pollIntervalMs: number;
  private readonly clock: Clock;
  private readonly logger: { error: (message: string, err?: unknown) => void };
  private timer: NodeJS.Timeout | null = null;
  private runningPromise: Promise<void> | null = null;
  private queuedTrigger = false;

  constructor(
    private readonly jobs: IPhotoJobRepository,
    private readonly items: IItemRepository,
    private readonly storage: IImageStorage,
    private readonly reworker: IPhotoReworker,
    options: PhotoJobWorkerOptions = {}
  ) {
    this.maxAttempts = options.maxAttempts ?? 3;
    this.baseBackoffMs = options.baseBackoffMs ?? 1000;
    this.pollIntervalMs = options.pollIntervalMs ?? 2000;
    this.clock = options.clock ?? new SystemClock();
    this.logger = options.logger ?? { error: (msg, err) => console.error(msg, err) };
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.trigger();
    }, this.pollIntervalMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** Fire-and-forget pump so HTTP uploads return immediately without overlapping runs. */
  trigger(): Promise<void> {
    if (this.runningPromise) {
      this.queuedTrigger = true;
      return this.runningPromise;
    }
    this.runningPromise = this.drain().finally(() => {
      this.runningPromise = null;
      if (this.queuedTrigger) {
        this.queuedTrigger = false;
        void this.trigger();
      }
    });
    return this.runningPromise;
  }

  /** Processes all currently eligible pending jobs sequentially. */
  async drain(): Promise<void> {
    while (await this.processNext()) {
      // Keep draining eligible jobs sequentially to stay CPU/laptop-safe.
    }
  }

  async processNext(): Promise<boolean> {
    const now = this.clock.now();
    const job = await this.jobs.claimNext(now);
    if (!job) return false;

    const item = await this.items.findById(job.itemId);
    if (!item) {
      await this.jobs.markCompleted(job.id, this.clock.now());
      return true;
    }

    let uploadedKeys: string[] = [];
    try {
      const originalBytes = await this.storage.get(job.originalKey);
      if (!originalBytes) {
        throw new Error(`Original photo not found for key ${job.originalKey}`);
      }

      const result = await this.reworker.rework(originalBytes, 'image/webp');
      if (result.source !== 'gemini' && result.fallbackReason) {
        this.logger.error(
          `[PhotoJobWorker] Item ${item.id} used studio-fallback: ${result.fallbackReason}`
        );
      }
      const flatLayKey = `users/${item.userId}/items/${item.id}/flatlay-${job.id}.${result.flatLayExtension}`;
      const thumbKey = `users/${item.userId}/items/${item.id}/thumb-${job.id}.${result.thumbnailExtension}`;

      const [flatLayStored, thumbStored] = await Promise.all([
        this.storage.put(flatLayKey, result.flatLayBuffer, result.flatLayContentType),
        this.storage.put(thumbKey, result.thumbnailBuffer, result.thumbnailContentType),
      ]);
      uploadedKeys = [flatLayStored.key, thumbStored.key];

      // Guard against the item being deleted while the reworker was running.
      const latestItem = await this.items.findById(item.id);
      if (!latestItem) {
        await this.storage.deleteMany(uploadedKeys);
        await this.jobs.markCompleted(job.id, this.clock.now());
        return true;
      }

      const previousDerivedKeys = [latestItem.photoUrl, latestItem.thumbnailUrl]
        .filter((u): u is string => Boolean(u))
        .map((u) => this.storage.keyFromUrl(u))
        .filter((k): k is string => k !== null && k.length > 0 && !uploadedKeys.includes(k));

      const tagPatch = buildTagPatch(latestItem, result.tags);
      await this.items.update(latestItem.id, {
        ...tagPatch,
        photoUrl: flatLayStored.url,
        thumbnailUrl: thumbStored.url,
        photoStatus: 'ready',
        photoError: null,
      });

      if (previousDerivedKeys.length > 0) {
        await this.storage.deleteMany(previousDerivedKeys).catch((err) => {
          this.logger.error('Failed to clean up previous derived photo objects', err);
        });
      }

      await this.jobs.markCompleted(job.id, this.clock.now());
    } catch (err) {
      if (uploadedKeys.length > 0) {
        await this.storage.deleteMany(uploadedKeys).catch(() => undefined);
      }
      const nextAttempts = job.attempts + 1;
      const message = err instanceof Error ? err.message : 'Photo processing failed';
      const failedAt = this.clock.now();

      if (nextAttempts >= this.maxAttempts) {
        await this.jobs.markFailed(job.id, nextAttempts, message, failedAt);
        await this.items.update(item.id, {
          photoStatus: 'failed',
          photoError: message,
        });
      } else {
        const delayMs = this.baseBackoffMs * Math.pow(2, nextAttempts - 1);
        const nextAttemptAt = new Date(failedAt.getTime() + delayMs);
        await this.jobs.scheduleRetry(job.id, nextAttempts, nextAttemptAt, message, failedAt);
      }
    }

    return true;
  }
}
