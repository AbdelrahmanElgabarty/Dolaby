import { LaundryLoad, NewLaundryLoad } from '../../../domain/entities/LaundryLoad';
import { ColorGroup } from '../../../domain/enums/ColorGroup';
import { FabricGroup } from '../../../domain/enums/FabricGroup';
import { LoadStage } from '../../../domain/enums/LoadStage';
import { ILoadRepository } from '../../interfaces/ILoadRepository';
import { PgQueryable } from './PgClient';

interface LoadRow {
  id: number;
  user_id: number;
  color_group: string;
  fabric_group: string;
  stage: string;
  created_at: string | Date;
}

interface LoadItemRow {
  load_id: number;
  item_id: number;
}

function mapLoad(row: LoadRow, itemIds: number[]): LaundryLoad {
  return {
    id: row.id,
    userId: row.user_id,
    itemIds,
    colorGroup: row.color_group as ColorGroup,
    fabricGroup: row.fabric_group as FabricGroup,
    stage: row.stage as LoadStage,
    createdAt: new Date(row.created_at),
  };
}

export class PgLoadRepository implements ILoadRepository {
  constructor(private readonly db: PgQueryable) {}

  private async getItemsForLoads(loadIds: number[]): Promise<Map<number, number[]>> {
    const map = new Map<number, number[]>();
    if (loadIds.length === 0) return map;
    const res = await this.db.query<LoadItemRow>(
      `SELECT load_id, item_id FROM laundry_load_items
       WHERE load_id = ANY($1)
       ORDER BY load_id ASC, position ASC`,
      [loadIds]
    );
    for (const r of res.rows) {
      const list = map.get(r.load_id) ?? [];
      list.push(r.item_id);
      map.set(r.load_id, list);
    }
    return map;
  }

  async create(load: NewLaundryLoad): Promise<LaundryLoad> {
    const res = await this.db.query<LoadRow>(
      `INSERT INTO laundry_loads (user_id, color_group, fabric_group, stage, created_at)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, user_id, color_group, fabric_group, stage, created_at`,
      [load.userId, load.colorGroup, load.fabricGroup, load.stage, new Date().toISOString()]
    );
    const created = res.rows[0];
    for (let i = 0; i < load.itemIds.length; i++) {
      await this.db.query(
        `INSERT INTO laundry_load_items (load_id, position, item_id) VALUES ($1, $2, $3)`,
        [created.id, i, load.itemIds[i]]
      );
    }
    return mapLoad(created, [...load.itemIds]);
  }

  async findById(id: number): Promise<LaundryLoad | null> {
    const res = await this.db.query<LoadRow>(
      `SELECT id, user_id, color_group, fabric_group, stage, created_at FROM laundry_loads WHERE id = $1`,
      [id]
    );
    if (!res.rows[0]) return null;
    const itemsMap = await this.getItemsForLoads([id]);
    return mapLoad(res.rows[0], itemsMap.get(id) ?? []);
  }

  async findByUser(userId: number): Promise<LaundryLoad[]> {
    const res = await this.db.query<LoadRow>(
      `SELECT id, user_id, color_group, fabric_group, stage, created_at
       FROM laundry_loads WHERE user_id = $1 ORDER BY id ASC`,
      [userId]
    );
    const itemsMap = await this.getItemsForLoads(res.rows.map((r) => r.id));
    return res.rows.map((r) => mapLoad(r, itemsMap.get(r.id) ?? []));
  }

  async findActiveByItemId(itemId: number): Promise<LaundryLoad | null> {
    const res = await this.db.query<LoadRow>(
      `SELECT l.id, l.user_id, l.color_group, l.fabric_group, l.stage, l.created_at
       FROM laundry_loads l
       JOIN laundry_load_items li ON li.load_id = l.id
       WHERE li.item_id = $1 AND l.stage <> $2
       LIMIT 1`,
      [itemId, LoadStage.DONE]
    );
    if (!res.rows[0]) return null;
    const itemsMap = await this.getItemsForLoads([res.rows[0].id]);
    return mapLoad(res.rows[0], itemsMap.get(res.rows[0].id) ?? []);
  }

  async update(load: LaundryLoad): Promise<LaundryLoad> {
    await this.db.query(
      `UPDATE laundry_loads SET color_group = $1, fabric_group = $2, stage = $3 WHERE id = $4`,
      [load.colorGroup, load.fabricGroup, load.stage, load.id]
    );
    await this.db.query(`DELETE FROM laundry_load_items WHERE load_id = $1`, [load.id]);
    for (let i = 0; i < load.itemIds.length; i++) {
      await this.db.query(
        `INSERT INTO laundry_load_items (load_id, position, item_id) VALUES ($1, $2, $3)`,
        [load.id, i, load.itemIds[i]]
      );
    }
    return { ...load, itemIds: [...load.itemIds] };
  }

  async delete(id: number): Promise<void> {
    await this.db.query(`DELETE FROM laundry_loads WHERE id = $1`, [id]);
  }

  async removeItem(itemId: number): Promise<void> {
    const affected = await this.db.query<{ load_id: number }>(
      `SELECT DISTINCT load_id FROM laundry_load_items WHERE item_id = $1`,
      [itemId]
    );
    await this.db.query(`DELETE FROM laundry_load_items WHERE item_id = $1`, [itemId]);
    for (const row of affected.rows) {
      const remaining = await this.db.query<{ item_id: number }>(
        `SELECT item_id FROM laundry_load_items WHERE load_id = $1 ORDER BY position ASC`,
        [row.load_id]
      );
      if (remaining.rows.length === 0) {
        await this.db.query(`DELETE FROM laundry_loads WHERE id = $1`, [row.load_id]);
      } else {
        await this.db.query(`DELETE FROM laundry_load_items WHERE load_id = $1`, [row.load_id]);
        for (let i = 0; i < remaining.rows.length; i++) {
          await this.db.query(
            `INSERT INTO laundry_load_items (load_id, position, item_id) VALUES ($1, $2, $3)`,
            [row.load_id, i, remaining.rows[i].item_id]
          );
        }
      }
    }
  }
}
