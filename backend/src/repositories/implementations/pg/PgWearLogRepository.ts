import { NewWearLog, WearLog } from '../../../domain/entities/WearLog';
import { IWearLogRepository } from '../../interfaces/IWearLogRepository';
import { PgQueryable } from './PgClient';

interface WearLogRow {
  id: number;
  user_id: number;
  worn_on: string;
}

interface WearLogItemRow {
  wear_log_id: number;
  item_id: number;
}

export class PgWearLogRepository implements IWearLogRepository {
  constructor(private readonly db: PgQueryable) {}

  async create(log: NewWearLog): Promise<WearLog> {
    const res = await this.db.query<WearLogRow>(
      `INSERT INTO wear_logs (user_id, worn_on) VALUES ($1, $2) RETURNING id, user_id, worn_on`,
      [log.userId, log.wornOn]
    );
    const created = res.rows[0];
    for (let i = 0; i < log.itemIds.length; i++) {
      await this.db.query(
        `INSERT INTO wear_log_items (wear_log_id, position, item_id) VALUES ($1, $2, $3)`,
        [created.id, i, log.itemIds[i]]
      );
    }
    return {
      id: created.id,
      userId: created.user_id,
      wornOn: created.worn_on,
      itemIds: [...log.itemIds],
    };
  }

  async findAll(userId: number): Promise<WearLog[]> {
    const res = await this.db.query<WearLogRow>(
      `SELECT id, user_id, worn_on FROM wear_logs WHERE user_id = $1 ORDER BY worn_on DESC, id DESC`,
      [userId]
    );
    if (res.rows.length === 0) return [];
    const ids = res.rows.map((r) => r.id);
    const placeholders = ids.map((_, idx) => `$${idx + 1}`).join(', ');
    const itemsRes = await this.db.query<WearLogItemRow>(
      `SELECT wear_log_id, item_id FROM wear_log_items
       WHERE wear_log_id IN (${placeholders})
       ORDER BY wear_log_id ASC, position ASC`,
      ids
    );
    const itemsMap = new Map<number, number[]>();
    for (const r of itemsRes.rows) {
      const list = itemsMap.get(r.wear_log_id) ?? [];
      list.push(r.item_id);
      itemsMap.set(r.wear_log_id, list);
    }
    return res.rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      wornOn: r.worn_on,
      itemIds: itemsMap.get(r.id) ?? [],
    }));
  }

  async removeItem(itemId: number): Promise<void> {
    const affected = await this.db.query<{ wear_log_id: number }>(
      `SELECT DISTINCT wear_log_id FROM wear_log_items WHERE item_id = $1`,
      [itemId]
    );
    await this.db.query(`DELETE FROM wear_log_items WHERE item_id = $1`, [itemId]);
    for (const row of affected.rows) {
      const remaining = await this.db.query<{ item_id: number }>(
        `SELECT item_id FROM wear_log_items WHERE wear_log_id = $1 ORDER BY position ASC`,
        [row.wear_log_id]
      );
      if (remaining.rows.length === 0) {
        await this.db.query(`DELETE FROM wear_logs WHERE id = $1`, [row.wear_log_id]);
      } else {
        await this.db.query(`DELETE FROM wear_log_items WHERE wear_log_id = $1`, [row.wear_log_id]);
        for (let i = 0; i < remaining.rows.length; i++) {
          await this.db.query(
            `INSERT INTO wear_log_items (wear_log_id, position, item_id) VALUES ($1, $2, $3)`,
            [row.wear_log_id, i, remaining.rows[i].item_id]
          );
        }
      }
    }
  }
}
