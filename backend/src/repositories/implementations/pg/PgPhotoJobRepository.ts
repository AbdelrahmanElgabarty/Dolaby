import { NewPhotoJob, PhotoJob, PhotoJobStatus } from '../../../domain/entities/PhotoJob';
import { IPhotoJobRepository } from '../../interfaces/IPhotoJobRepository';
import { PgQueryable } from './PgClient';

interface PhotoJobRow {
  id: number;
  item_id: number;
  user_id: number;
  original_key: string | null;
  status: string;
  attempts: number;
  last_error: string | null;
  next_attempt_at: string | Date | null;
  created_at: string | Date;
  updated_at: string | Date;
}

function mapRow(row: PhotoJobRow): PhotoJob {
  return {
    id: row.id,
    itemId: row.item_id,
    userId: row.user_id,
    originalKey: row.original_key ?? '',
    status: row.status as PhotoJobStatus,
    attempts: row.attempts,
    lastError: row.last_error ?? undefined,
    nextAttemptAt: row.next_attempt_at ? new Date(row.next_attempt_at) : undefined,
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
  };
}

export class PgPhotoJobRepository implements IPhotoJobRepository {
  constructor(private readonly db: PgQueryable) {}

  async enqueue(job: NewPhotoJob, now: Date = new Date()): Promise<PhotoJob> {
    const isoNow = now.toISOString();
    const res = await this.db.query<PhotoJobRow>(
      `INSERT INTO photo_jobs (
        item_id, user_id, original_key, status, attempts, last_error, next_attempt_at, created_at, updated_at
      ) VALUES ($1, $2, $3, 'pending', 0, NULL, $4, $5, $5)
      RETURNING *`,
      [
        job.itemId,
        job.userId,
        job.originalKey,
        job.nextAttemptAt ? job.nextAttemptAt.toISOString() : null,
        isoNow,
      ]
    );
    return mapRow(res.rows[0]);
  }

  async claimNext(now: Date): Promise<PhotoJob | null> {
    const isoNow = now.toISOString();
    // Two-step conditional claim works identically in Postgres and pg-mem.
    for (let attempt = 0; attempt < 3; attempt++) {
      const candidate = await this.db.query<{ id: number }>(
        `SELECT id FROM photo_jobs
         WHERE status = 'pending' AND (next_attempt_at IS NULL OR next_attempt_at <= $1)
         ORDER BY created_at ASC, id ASC
         LIMIT 1`,
        [isoNow]
      );
      const id = candidate.rows[0]?.id;
      if (!id) return null;

      const claimed = await this.db.query<PhotoJobRow>(
        `UPDATE photo_jobs
         SET status = 'processing', updated_at = $2
         WHERE id = $1 AND status = 'pending'
         RETURNING *`,
        [id, isoNow]
      );
      if (claimed.rows[0]) return mapRow(claimed.rows[0]);
    }
    return null;
  }

  async findById(id: number): Promise<PhotoJob | null> {
    const res = await this.db.query<PhotoJobRow>('SELECT * FROM photo_jobs WHERE id = $1', [id]);
    return res.rows[0] ? mapRow(res.rows[0]) : null;
  }

  async findByItem(itemId: number): Promise<PhotoJob[]> {
    const res = await this.db.query<PhotoJobRow>(
      'SELECT * FROM photo_jobs WHERE item_id = $1 ORDER BY id ASC',
      [itemId]
    );
    return res.rows.map(mapRow);
  }

  async markCompleted(id: number, now: Date): Promise<PhotoJob | null> {
    const res = await this.db.query<PhotoJobRow>(
      `UPDATE photo_jobs
       SET status = 'completed', last_error = NULL, next_attempt_at = NULL, updated_at = $2
       WHERE id = $1
       RETURNING *`,
      [id, now.toISOString()]
    );
    return res.rows[0] ? mapRow(res.rows[0]) : null;
  }

  async scheduleRetry(
    id: number,
    attempts: number,
    nextAttemptAt: Date,
    lastError: string,
    now: Date
  ): Promise<PhotoJob | null> {
    const res = await this.db.query<PhotoJobRow>(
      `UPDATE photo_jobs
       SET status = 'pending', attempts = $2, next_attempt_at = $3, last_error = $4, updated_at = $5
       WHERE id = $1
       RETURNING *`,
      [id, attempts, nextAttemptAt.toISOString(), lastError, now.toISOString()]
    );
    return res.rows[0] ? mapRow(res.rows[0]) : null;
  }

  async markFailed(
    id: number,
    attempts: number,
    lastError: string,
    now: Date
  ): Promise<PhotoJob | null> {
    const res = await this.db.query<PhotoJobRow>(
      `UPDATE photo_jobs
       SET status = 'failed', attempts = $2, next_attempt_at = NULL, last_error = $3, updated_at = $4
       WHERE id = $1
       RETURNING *`,
      [id, attempts, lastError, now.toISOString()]
    );
    return res.rows[0] ? mapRow(res.rows[0]) : null;
  }

  async deleteByItem(itemId: number): Promise<void> {
    await this.db.query('DELETE FROM photo_jobs WHERE item_id = $1', [itemId]);
  }
}
