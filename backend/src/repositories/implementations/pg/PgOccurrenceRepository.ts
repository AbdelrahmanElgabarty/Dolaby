import { TaskOccurrence } from '../../../domain/entities/TaskOccurrence';
import { OccurrenceStatus } from '../../../domain/enums/OccurrenceStatus';
import { IOccurrenceRepository } from '../../interfaces/IOccurrenceRepository';
import { PgQueryable } from './PgClient';

interface OccurrenceRow {
  id: number;
  recurring_task_id: number;
  user_id: number;
  period_key: string;
  due_date: string;
  status: string;
  created_at: string | Date;
}

function mapRow(row: OccurrenceRow): TaskOccurrence {
  return {
    id: row.id,
    recurringTaskId: row.recurring_task_id,
    userId: row.user_id,
    periodKey: row.period_key,
    dueDate: row.due_date,
    status: row.status as OccurrenceStatus,
    createdAt: new Date(row.created_at),
  };
}

export class PgOccurrenceRepository implements IOccurrenceRepository {
  constructor(private readonly db: PgQueryable) {}

  async createIfNotExists(
    data: Omit<TaskOccurrence, 'id'>
  ): Promise<{ occurrence: TaskOccurrence; created: boolean }> {
    const res = await this.db.query<OccurrenceRow>(
      `INSERT INTO task_occurrences (recurring_task_id, user_id, period_key, due_date, status, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (recurring_task_id, period_key) DO NOTHING
       RETURNING id, recurring_task_id, user_id, period_key, due_date, status, created_at`,
      [
        data.recurringTaskId,
        data.userId,
        data.periodKey,
        data.dueDate,
        data.status,
        data.createdAt.toISOString(),
      ]
    );
    if (res.rows[0]) {
      return { occurrence: mapRow(res.rows[0]), created: true };
    }
    const existing = await this.db.query<OccurrenceRow>(
      `SELECT id, recurring_task_id, user_id, period_key, due_date, status, created_at
       FROM task_occurrences WHERE recurring_task_id = $1 AND period_key = $2`,
      [data.recurringTaskId, data.periodKey]
    );
    return { occurrence: mapRow(existing.rows[0]), created: false };
  }

  async findById(id: number): Promise<TaskOccurrence | null> {
    const res = await this.db.query<OccurrenceRow>(
      `SELECT id, recurring_task_id, user_id, period_key, due_date, status, created_at
       FROM task_occurrences WHERE id = $1`,
      [id]
    );
    return res.rows[0] ? mapRow(res.rows[0]) : null;
  }

  async findByUserAndPeriod(userId: number, periodKey: string): Promise<TaskOccurrence[]> {
    const res = await this.db.query<OccurrenceRow>(
      `SELECT id, recurring_task_id, user_id, period_key, due_date, status, created_at
       FROM task_occurrences WHERE user_id = $1 AND period_key = $2 ORDER BY id ASC`,
      [userId, periodKey]
    );
    return res.rows.map(mapRow);
  }

  async update(occurrence: TaskOccurrence): Promise<void> {
    await this.db.query(
      `UPDATE task_occurrences SET status = $1, due_date = $2 WHERE id = $3`,
      [occurrence.status, occurrence.dueDate, occurrence.id]
    );
  }
}
