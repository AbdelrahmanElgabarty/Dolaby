import crypto from 'crypto';
import { Item } from '../../domain/entities/Item';
import { AppError, NotFoundError } from '../../domain/errors/AppError';
import { IItemRepository } from '../../repositories/interfaces/IItemRepository';
import { IPhotoJobRepository } from '../../repositories/interfaces/IPhotoJobRepository';
import { IRedrawQueue } from '../../repositories/interfaces/IRedrawQueue';
import { IImageStorage } from './IImageStorage';
import { validateAndStripImage } from './imageValidation';
import { renderAiCanvas } from './StudioBaselineReworker';

export interface RedrawTask {
  id: number;
  photo: string;
}

// The "redrawn" prefix in the file name is the marker, so no database column is needed.
export class RedrawService {
  constructor(
    private readonly items: IItemRepository,
    private readonly queue: IRedrawQueue,
    private readonly storage: IImageStorage,
    private readonly jobs: IPhotoJobRepository,
    private readonly isUserAllowed?: (userId: number) => Promise<boolean>,
    private readonly resolveAllowedUserIds?: () => Promise<number[]>
  ) {}

  async pending(limit = 10): Promise<RedrawTask[]> {
    const allowedUserIds = this.resolveAllowedUserIds ? await this.resolveAllowedUserIds() : undefined;
    if (allowedUserIds && allowedUserIds.length === 0) return [];
    const items = await this.queue.findAwaitingRedraw(limit, allowedUserIds);
    const allowed: Item[] = [];
    for (const item of items) {
      if (this.isUserAllowed && !(await this.isUserAllowed(item.userId))) continue;
      allowed.push(item);
    }
    // The answer is read by an AI agent, so no user-typed text and no address outside the item's own folder.
    return allowed
      .filter((i) => this.storage.keyFromUrl(i.originalPhotoUrl!)?.startsWith(`users/${i.userId}/items/${i.id}/`))
      .map((i) => ({ id: i.id, photo: i.originalPhotoUrl! }));
  }

  /** Returns the original photo bytes for an allowed, ready item so agents restricted to the app host can fetch it. */
  async getSourcePhoto(itemId: number): Promise<{ bytes: Buffer; contentType: string }> {
    const item = await this.ready(itemId);
    const key = this.storage.keyFromUrl(item.originalPhotoUrl!);
    if (!key || !key.startsWith(`users/${item.userId}/items/${itemId}/`)) {
      throw new NotFoundError(`Item with ID ${itemId} not found`);
    }
    const bytes = await this.storage.get(key);
    if (!bytes) throw new NotFoundError(`Source photo for item ${itemId} not found`);
    const contentType = key.endsWith('.png')
      ? 'image/png'
      : key.endsWith('.jpg') || key.endsWith('.jpeg')
        ? 'image/jpeg'
        : 'image/webp';
    return { bytes, contentType };
  }

  /** Swaps in a redrawn picture, only if it was made from the photo the item still has. */
  async submit(itemId: number, photo: string, image: Buffer): Promise<Item> {
    const normalized = await validateAndStripImage(image);
    const rendered = await renderAiCanvas(normalized.buffer);
    return this.replace(itemId, photo, rendered.flatLayBuffer, rendered.thumbnailBuffer);
  }

  /** Keeps the current picture and takes the item off the queue. */
  async skip(itemId: number): Promise<Item> {
    const item = await this.ready(itemId);
    const [picture, thumb] = await Promise.all([this.read(item.photoUrl), this.read(item.thumbnailUrl)]);
    return this.replace(itemId, item.originalPhotoUrl!, picture, thumb);
  }

  /** Puts back the picture made at upload time. */
  async undo(itemId: number): Promise<Item> {
    const item = await this.ready(itemId);
    const job = (await this.jobs.findByItem(itemId)).sort((a, b) => b.id - a.id)[0];
    if (!job) throw new AppError(409, 'No earlier picture to restore');
    const base = `users/${item.userId}/items/${itemId}`;
    const [picture, thumb] = await Promise.all(
      [`${base}/flatlay-${job.id}.webp`, `${base}/thumb-${job.id}.webp`].map((k) => this.storage.get(k))
    );
    if (!picture || !thumb) throw new AppError(409, 'No earlier picture to restore');
    return this.replace(itemId, item.originalPhotoUrl!, picture, thumb);
  }

  private async ready(itemId: number): Promise<Item> {
    const item = await this.items.findById(itemId);
    if (!item) throw new NotFoundError(`Item with ID ${itemId} not found`);
    if (this.isUserAllowed && !(await this.isUserAllowed(item.userId))) {
      throw new NotFoundError(`Item with ID ${itemId} not found`);
    }
    if (item.photoStatus !== 'ready' || !item.originalPhotoUrl) {
      throw new AppError(409, 'This item has no finished photo');
    }
    return item;
  }

  private async read(url: string | undefined): Promise<Buffer> {
    const key = url ? this.storage.keyFromUrl(url) : null;
    const bytes = key ? await this.storage.get(key) : null;
    if (!bytes) throw new AppError(409, 'The current picture is missing');
    return bytes;
  }

  private async replace(itemId: number, photo: string, picture: Buffer, thumb: Buffer): Promise<Item> {
    const stale = () => new AppError(409, 'The photo changed since it was handed out');
    const item = await this.ready(itemId);
    if (item.originalPhotoUrl !== photo) throw stale();

    const base = `users/${item.userId}/items/${itemId}`;
    const suffix = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
    const stored = await Promise.all([
      this.storage.put(`${base}/redrawn-${suffix}.webp`, picture, 'image/webp'),
      this.storage.put(`${base}/redrawn-thumb-${suffix}.webp`, thumb, 'image/webp'),
    ]);

    // The owner may have re-uploaded or deleted the item while the files were being written.
    const latest = await this.items.findById(itemId);
    if (!latest || latest.originalPhotoUrl !== photo || latest.photoStatus !== 'ready') {
      await this.storage.deleteMany(stored.map((s) => s.key));
      throw stale();
    }

    // Read the old names before updating: the in-memory store changes this same object.
    // Upload-time pictures are kept for undo. Only an earlier redraw is thrown away.
    const oldKeys = [latest.photoUrl, latest.thumbnailUrl]
      .map((u) => (u ? this.storage.keyFromUrl(u) : null))
      .filter((k): k is string => Boolean(k && k.includes('/redrawn-')));

    const updated = await this.items.update(itemId, { photoUrl: stored[0].url, thumbnailUrl: stored[1].url });
    if (oldKeys.length > 0) await this.storage.deleteMany(oldKeys).catch(() => undefined);

    return updated!;
  }
}
