import { NewRecurringTask, RecurringTask } from '../../../domain/entities/RecurringTask';
import { DayOfWeek } from '../../../domain/enums/DayOfWeek';
import { IRecurringTaskRepository } from '../../interfaces/IRecurringTaskRepository';
import { PgQueryable } from './PgClient';

interface RecurringTaskRow {
  id: number;
  user_id: number;
  title: string;
  day_of_week: string;
  active: boolean;
  created_at: string | Date;
}

function mapRow(row: RecurringTaskRow): RecurringTask {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    dayOfWeek: row.day_of_week as DayOfWeek,
    active: Boolean(row.active),
    createdAt: new Date(row.created_at),
  };
}

export class PgRecurringTaskRepository implements IRecurringTaskRepository {
  constructor(private readonly db: PgQueryable) {}

  async create(data: NewRecurringTask): Promise<RecurringTask> {
    const res = await this.db.query<RecurringTaskRow>(
      `INSERT INTO recurring_tasks (user_id, title, day_of_week, active, created_at)
       VALUES ($1, $2, $3, TRUE, $4)
       RETURNING id, user_id, title, day_of_week, active, created_at`,
      [data.userId, data.title, data.dayOfWeek, new Date().toISOString()]
    );
    return mapRow(res.rows[0]);
  }

  async findById(id: number): Promise<RecurringTask | null> {
    const res = await this.db.query<RecurringTaskRow>(
      `SELECT id, user_id, title, day_of_week, active, created_at FROM recurring_tasks WHERE id = $1`,
      [id]
    );
    return res.rows[0] ? mapRow(res.rows[0]) : null;
  }

  async findActiveByUser(userId: number): Promise<RecurringTask[]> {
    const res = await this.db.query<RecurringTaskRow>(
      `SELECT id, user_id, title, day_of_week, active, created_at
       FROM recurring_tasks WHERE user_id = $1 AND active = TRUE ORDER BY id ASC`,
      [userId]
    );
    return res.rows.map(mapRow);
  }

  async findAllActive(): Promise<RecurringTask[]> {
    const res = await this.db.query<RecurringTaskRow>(
      `SELECT id, user_id, title, day_of_week, active, created_at
       FROM recurring_tasks WHERE active = TRUE ORDER BY id ASC`
    );
    return res.rows.map(mapRow);
  }

  async update(task: RecurringTask): Promise<void> {
    await this.db.query(
      `UPDATE recurring_tasks SET title = $1, day_of_week = $2, active = $3 WHERE id = $4`,
      [task.title, task.dayOfWeek, task.active, task.id]
    );
  }
}
