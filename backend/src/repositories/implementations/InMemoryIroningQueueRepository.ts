import { IIroningQueueRepository, IroningQueueEntry } from '../interfaces/IIroningQueueRepository';

export class InMemoryIroningQueueRepository implements IIroningQueueRepository {
  private entries: IroningQueueEntry[] = [];

  async enqueue(entry: Omit<IroningQueueEntry, 'createdAt'>): Promise<IroningQueueEntry> {
    const existing = this.entries.find((e) => e.itemId === entry.itemId);
    if (existing) return existing;
    const created: IroningQueueEntry = { ...entry, createdAt: new Date() };
    this.entries.push(created);
    return created;
  }

  async findByUser(userId: number): Promise<IroningQueueEntry[]> {
    return this.entries.filter((e) => e.userId === userId);
  }

  async remove(itemId: number): Promise<void> {
    this.entries = this.entries.filter((e) => e.itemId !== itemId);
  }
}
