import { NewPhotoJob, PhotoJob } from '../../domain/entities/PhotoJob';
import { IPhotoJobRepository } from '../interfaces/IPhotoJobRepository';

export class InMemoryPhotoJobRepository implements IPhotoJobRepository {
  private jobs: PhotoJob[] = [];
  private nextId = 1;

  async enqueue(job: NewPhotoJob, now: Date = new Date()): Promise<PhotoJob> {
    const record: PhotoJob = {
      id: this.nextId++,
      itemId: job.itemId,
      userId: job.userId,
      originalKey: job.originalKey,
      status: 'pending',
      attempts: 0,
      nextAttemptAt: job.nextAttemptAt,
      createdAt: new Date(now.getTime()),
      updatedAt: new Date(now.getTime()),
    };
    this.jobs.push(record);
    return { ...record };
  }

  async claimNext(now: Date): Promise<PhotoJob | null> {
    const eligible = this.jobs
      .filter(
        (j) =>
          j.status === 'pending' &&
          (!j.nextAttemptAt || j.nextAttemptAt.getTime() <= now.getTime())
      )
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id - b.id)[0];

    if (!eligible) return null;
    eligible.status = 'processing';
    eligible.updatedAt = new Date(now.getTime());
    return { ...eligible };
  }

  async findById(id: number): Promise<PhotoJob | null> {
    const job = this.jobs.find((j) => j.id === id);
    return job ? { ...job } : null;
  }

  async findByItem(itemId: number): Promise<PhotoJob[]> {
    return this.jobs.filter((j) => j.itemId === itemId).map((j) => ({ ...j }));
  }

  async markCompleted(id: number, now: Date): Promise<PhotoJob | null> {
    const job = this.jobs.find((j) => j.id === id);
    if (!job) return null;
    job.status = 'completed';
    job.lastError = undefined;
    job.nextAttemptAt = undefined;
    job.updatedAt = new Date(now.getTime());
    return { ...job };
  }

  async scheduleRetry(
    id: number,
    attempts: number,
    nextAttemptAt: Date,
    lastError: string,
    now: Date
  ): Promise<PhotoJob | null> {
    const job = this.jobs.find((j) => j.id === id);
    if (!job) return null;
    job.status = 'pending';
    job.attempts = attempts;
    job.lastError = lastError;
    job.nextAttemptAt = new Date(nextAttemptAt.getTime());
    job.updatedAt = new Date(now.getTime());
    return { ...job };
  }

  async markFailed(
    id: number,
    attempts: number,
    lastError: string,
    now: Date
  ): Promise<PhotoJob | null> {
    const job = this.jobs.find((j) => j.id === id);
    if (!job) return null;
    job.status = 'failed';
    job.attempts = attempts;
    job.lastError = lastError;
    job.nextAttemptAt = undefined;
    job.updatedAt = new Date(now.getTime());
    return { ...job };
  }

  async deleteByItem(itemId: number): Promise<void> {
    this.jobs = this.jobs.filter((j) => j.itemId !== itemId);
  }
}
