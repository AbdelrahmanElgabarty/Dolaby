import { Item } from '../../domain/entities/Item';

/** Items of every user whose picture has not been redrawn yet. */
export interface IRedrawQueue {
  findAwaitingRedraw(limit: number, allowedUserIds?: number[]): Promise<Item[]>;
}
