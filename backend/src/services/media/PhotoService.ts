import crypto from 'crypto';
import { Item } from '../../domain/entities/Item';
import { NotFoundError } from '../../domain/errors/AppError';
import { IItemRepository } from '../../repositories/interfaces/IItemRepository';
import { IPhotoJobRepository } from '../../repositories/interfaces/IPhotoJobRepository';
import { ItemReferenceCleaner } from '../items/ItemReferenceCleaner';
import { IImageStorage } from './IImageStorage';
import { validateAndStripImage } from './imageValidation';
import { PhotoJobWorker } from './PhotoJobWorker';

export interface UploadPhotoResult {
  item: Item;
  jobId: number;
}

export class PhotoService implements ItemReferenceCleaner {
  constructor(
    private readonly items: IItemRepository,
    private readonly storage: IImageStorage,
    private readonly jobs: IPhotoJobRepository,
    private readonly worker: PhotoJobWorker
  ) {}

  async uploadPhoto(userId: number, itemId: number, rawBuffer: Buffer, sourceBuffer?: Buffer): Promise<UploadPhotoResult> {
    // rawBuffer is what gets shown; sourceBuffer is the unedited photo behind it, when the app sends one.
    const item = await this.items.findById(itemId);
    if (!item || item.userId !== userId) {
      throw new NotFoundError(`Item with ID ${itemId} not found`);
    }

    const normalized = await validateAndStripImage(rawBuffer);
    const suffix = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
    const originalKey = `users/${userId}/items/${itemId}/original-${suffix}.${normalized.extension}`;

    const stored = await this.storage.put(originalKey, normalized.buffer, normalized.contentType);
    let original = stored;
    if (sourceBuffer) {
      const source = await validateAndStripImage(sourceBuffer);
      const sourceKey = `users/${userId}/items/${itemId}/source-${suffix}.${source.extension}`;
      original = await this.storage.put(sourceKey, source.buffer, source.contentType);
    }

    const previousOriginalKey = item.originalPhotoUrl
      ? this.storage.keyFromUrl(item.originalPhotoUrl)
      : null;

    const updated = await this.items.update(itemId, {
      originalPhotoUrl: original.url,
      photoStatus: 'processing',
      photoError: null,
    });
    if (!updated) {
      await this.storage.deleteMany([stored.key, original.key]).catch(() => undefined);
      throw new NotFoundError(`Item with ID ${itemId} not found`);
    }

    const job = await this.jobs.enqueue({
      itemId,
      userId,
      originalKey: stored.key,
    });

    const userPrefix = `users/${userId}/items/`;
    if (previousOriginalKey && previousOriginalKey !== stored.key && previousOriginalKey.startsWith(userPrefix)) {
      await this.storage.delete(previousOriginalKey).catch(() => undefined);
    }

    const snapshot = { ...updated };

    // Return immediately (<500ms); worker processes flat-lay & auto-tagging asynchronously.
    void this.worker.trigger();

    return { item: snapshot, jobId: job.id };
  }

  /**
   * ItemReferenceCleaner hook: removes photo jobs and deletes original, flat-lay,
   * and thumbnail objects from storage before the item row is deleted.
   */
  async removeItem(userId: number, itemId: number): Promise<void> {
    const item = await this.items.findById(itemId);
    if (!item || item.userId !== userId) return;

    const userPrefix = `users/${userId}/items/`;
    const keys = new Set<string>();
    for (const url of [item.originalPhotoUrl, item.photoUrl, item.thumbnailUrl]) {
      if (!url) continue;
      const key = this.storage.keyFromUrl(url);
      // Only ever delete objects owned by this user (F1 defense-in-depth).
      if (key && key.startsWith(userPrefix)) keys.add(key);
    }

    const itemJobs = await this.jobs.findByItem(itemId);
    for (const job of itemJobs) {
      if (job.originalKey && job.originalKey.startsWith(userPrefix)) keys.add(job.originalKey);
      // Upload-time pictures stay after a redraw (for undo), so the item URLs may not list them.
      keys.add(`users/${userId}/items/${itemId}/flatlay-${job.id}.webp`);
      keys.add(`users/${userId}/items/${itemId}/thumb-${job.id}.webp`);
    }

    await this.jobs.deleteByItem(itemId);
    if (keys.size > 0) {
      await this.storage.deleteMany(Array.from(keys));
    }
  }
}
