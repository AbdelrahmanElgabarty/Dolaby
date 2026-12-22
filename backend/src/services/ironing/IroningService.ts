import { Item } from '../../domain/entities/Item';
import { ItemStatus } from '../../domain/enums/ItemStatus';
import { ConflictError } from '../../domain/errors/ConflictError';
import { ForbiddenError, NotFoundError } from '../../domain/errors/AppError';
import { IIroningQueueRepository } from '../../repositories/interfaces/IIroningQueueRepository';
import { ItemReferenceCleaner } from '../items/ItemReferenceCleaner';
import { IroningQueue, ItemStatusUpdater } from '../laundry/ports';
import { IroningTask } from './IroningTask';
import { CareInstructionProvider, IroningItemReader } from './ports';

/**
 * Manages the ironing queue: Laundry hands items over via enqueue(), and only this
 * service moves them to clean via markIroned(). When backed by a repository, the
 * queue and care instructions are persisted across server restarts.
 */
export class IroningService implements IroningQueue, ItemReferenceCleaner {
  constructor(
    private readonly items: IroningItemReader,
    private readonly statusUpdater: ItemStatusUpdater,
    private readonly care: CareInstructionProvider,
    private readonly queueRepo?: IIroningQueueRepository
  ) {}

  async getQueue(userId: number): Promise<IroningTask[]> {
    const waiting = await this.items.listItems(userId, { status: ItemStatus.IRONING });
    if (!this.queueRepo) {
      return waiting.map((item) => {
        const care = this.care.instructionsFor(item.fabric);
        return { item, temperature: care.getTemperature(), notes: care.getNotes() };
      });
    }

    const entries = await this.queueRepo.findByUser(userId);
    const byItemId = new Map(entries.map((e) => [e.itemId, e]));
    return waiting.map((item) => {
      const entry = byItemId.get(item.id);
      if (entry) {
        return {
          item,
          temperature: entry.instructions.temperature,
          notes: entry.instructions.notes,
        };
      }
      const care = this.care.instructionsFor(item.fabric);
      return { item, temperature: care.getTemperature(), notes: care.getNotes() };
    });
  }

  async markIroned(userId: number, itemId: number): Promise<Item> {
    await this.waitingItem(userId, itemId);
    const updated = await this.statusUpdater.updateStatus(itemId, ItemStatus.CLEAN);
    if (this.queueRepo) {
      await this.queueRepo.remove(itemId);
    }
    return updated;
  }

  async enqueue(userId: number, itemId: number): Promise<void> {
    const item = await this.waitingItem(userId, itemId);
    if (this.queueRepo) {
      const care = this.care.instructionsFor(item.fabric);
      await this.queueRepo.enqueue({
        userId,
        itemId,
        fabric: item.fabric,
        instructions: {
          temperature: care.getTemperature(),
          notes: care.getNotes(),
        },
      });
    }
  }

  async removeItem(_userId: number, itemId: number): Promise<void> {
    if (this.queueRepo) {
      await this.queueRepo.remove(itemId);
    }
  }

  private async waitingItem(userId: number, itemId: number): Promise<Item> {
    const item = await this.items.getById(itemId);
    if (!item) {
      throw new NotFoundError(`Item ${itemId} not found`);
    }
    if (item.userId !== userId) {
      throw new ForbiddenError(`Item ${itemId} belongs to another user`);
    }
    if (item.status !== ItemStatus.IRONING) {
      throw new ConflictError(`Item ${itemId} is not waiting to be ironed`);
    }
    return item;
  }
}