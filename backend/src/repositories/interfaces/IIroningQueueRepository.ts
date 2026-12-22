export interface IroningQueueEntry {
  userId: number;
  itemId: number;
  fabric: string;
  instructions: {
    temperature: number;
    notes: string[];
  };
  createdAt: Date;
}

export interface IIroningQueueRepository {
  enqueue(entry: Omit<IroningQueueEntry, 'createdAt'>): Promise<IroningQueueEntry>;
  findByUser(userId: number): Promise<IroningQueueEntry[]>;
  remove(itemId: number): Promise<void>;
}
