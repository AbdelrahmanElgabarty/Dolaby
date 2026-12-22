import { Reminder } from '../../../domain/entities/Reminder';
import { IReminderRepository } from '../../interfaces/IReminderRepository';
import { PgQueryable } from './PgClient';

interface ReminderRow {
  id: number;
  user_id: number;
  occurrence_id: number;
  message: string;
  is_read: boolean;
  created_at: string | Date;
}

function mapRow(row: ReminderRow): Reminder {
  return {
    id: row.id,
    userId: row.user_id,
    occurrenceId: row.occurrence_id,
    message: row.message,
    read: Boolean(row.is_read),
    createdAt: new Date(row.created_at),
  };
}

export class PgReminderRepository implements IReminderRepository {
  constructor(private readonly db: PgQueryable) {}

  async createIfNotExists(
    data: Omit<Reminder, 'id'>
  ): Promise<{ reminder: Reminder; created: boolean }> {
    const res = await this.db.query<ReminderRow>(
      `INSERT INTO reminders (user_id, occurrence_id, message, is_read, created_at)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (occurrence_id) DO NOTHING
       RETURNING id, user_id, occurrence_id, message, is_read, created_at`,
      [data.userId, data.occurrenceId, data.message, data.read, data.createdAt.toISOString()]
    );
    if (res.rows[0]) {
      return { reminder: mapRow(res.rows[0]), created: true };
    }
    const existing = await this.db.query<ReminderRow>(
      `SELECT id, user_id, occurrence_id, message, is_read, created_at
       FROM reminders WHERE occurrence_id = $1`,
      [data.occurrenceId]
    );
    return { reminder: mapRow(existing.rows[0]), created: false };
  }

  async findByUser(userId: number): Promise<Reminder[]> {
    const res = await this.db.query<ReminderRow>(
      `SELECT id, user_id, occurrence_id, message, is_read, created_at
       FROM reminders WHERE user_id = $1 ORDER BY id ASC`,
      [userId]
    );
    return res.rows.map(mapRow);
  }

  async findById(id: number): Promise<Reminder | null> {
    const res = await this.db.query<ReminderRow>(
      `SELECT id, user_id, occurrence_id, message, is_read, created_at
       FROM reminders WHERE id = $1`,
      [id]
    );
    return res.rows[0] ? mapRow(res.rows[0]) : null;
  }

  async update(reminder: Reminder): Promise<void> {
    await this.db.query(`UPDATE reminders SET is_read = $1, message = $2 WHERE id = $3`, [
      reminder.read,
      reminder.message,
      reminder.id,
    ]);
  }
}
