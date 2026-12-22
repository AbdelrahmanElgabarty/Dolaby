import { NewPhotoJob, PhotoJob } from '../../domain/entities/PhotoJob';

export interface IPhotoJobRepository {
  enqueue(job: NewPhotoJob, now?: Date): Promise<PhotoJob>;
  claimNext(now: Date): Promise<PhotoJob | null>;
  findById(id: number): Promise<PhotoJob | null>;
  findByItem(itemId: number): Promise<PhotoJob[]>;
  markCompleted(id: number, now: Date): Promise<PhotoJob | null>;
  scheduleRetry(
    id: number,
    attempts: number,
    nextAttemptAt: Date,
    lastError: string,
    now: Date
  ): Promise<PhotoJob | null>;
  markFailed(id: number, attempts: number, lastError: string, now: Date): Promise<PhotoJob | null>;
  deleteByItem(itemId: number): Promise<void>;
}
