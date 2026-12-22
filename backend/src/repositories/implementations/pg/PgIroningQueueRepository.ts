import { IIroningQueueRepository, IroningQueueEntry } from '../../interfaces/IIroningQueueRepository';
import { PgQueryable } from './PgClient';

interface IroningQueueRow {
  user_id: number;
  item_id: number;
  fabric: string;
  instructions: string;
  created_at: string | Date;
}

function mapRow(row: IroningQueueRow): IroningQueueEntry {
  return {
    userId: row.user_id,
    itemId: row.item_id,
    fabric: row.fabric,
    instructions: JSON.parse(row.instructions) as { temperature: number; notes: string[] },
    createdAt: new Date(row.created_at),
  };
}

export class PgIroningQueueRepository implements IIroningQueueRepository {
  constructor(private readonly db: PgQueryable) {}

  async enqueue(entry: Omit<IroningQueueEntry, 'createdAt'>): Promise<IroningQueueEntry> {
    const instructionsJson = JSON.stringify(entry.instructions);
    const res = await this.db.query<IroningQueueRow>(
      `INSERT INTO ironing_queue (user_id, item_id, fabric, instructions, created_at)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (item_id) DO UPDATE SET
         fabric = EXCLUDED.fabric,
         instructions = EXCLUDED.instructions
       RETURNING user_id, item_id, fabric, instructions, created_at`,
      [entry.userId, entry.itemId, entry.fabric, instructionsJson, new Date().toISOString()]
    );
    return mapRow(res.rows[0]);
  }

  async findByUser(userId: number): Promise<IroningQueueEntry[]> {
    const res = await this.db.query<IroningQueueRow>(
      `SELECT user_id, item_id, fabric, instructions, created_at
       FROM ironing_queue WHERE user_id = $1 ORDER BY id ASC`,
      [userId]
    );
    return res.rows.map(mapRow);
  }

  async remove(itemId: number): Promise<void> {
    await this.db.query(`DELETE FROM ironing_queue WHERE item_id = $1`, [itemId]);
  }
}
