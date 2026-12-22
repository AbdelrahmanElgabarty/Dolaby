import { NewOutfit, Outfit } from '../../../domain/entities/Outfit';
import { IOutfitRepository } from '../../interfaces/IOutfitRepository';
import { PgQueryable } from './PgClient';

interface OutfitRow {
  id: number;
  user_id: number;
  name: string;
  occasion: string | null;
  season: string | null;
  created_at: string | Date;
}

interface OutfitItemRow {
  outfit_id: number;
  item_id: number;
}

function mapOutfit(row: OutfitRow, itemIds: number[]): Outfit {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    itemIds,
    occasion: row.occasion,
    season: row.season,
    createdAt: new Date(row.created_at),
  };
}

export class PgOutfitRepository implements IOutfitRepository {
  constructor(private readonly db: PgQueryable) {}

  async create(outfit: NewOutfit): Promise<Outfit> {
    const res = await this.db.query<OutfitRow>(
      `INSERT INTO outfits (user_id, name, occasion, season, created_at)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, user_id, name, occasion, season, created_at`,
      [outfit.userId, outfit.name, outfit.occasion, outfit.season, new Date().toISOString()]
    );
    const created = res.rows[0];
    for (let i = 0; i < outfit.itemIds.length; i++) {
      await this.db.query(
        `INSERT INTO outfit_items (outfit_id, position, item_id) VALUES ($1, $2, $3)`,
        [created.id, i, outfit.itemIds[i]]
      );
    }
    return mapOutfit(created, [...outfit.itemIds]);
  }

  async findAll(userId: number): Promise<Outfit[]> {
    const res = await this.db.query<OutfitRow>(
      `SELECT id, user_id, name, occasion, season, created_at
       FROM outfits WHERE user_id = $1 ORDER BY id ASC`,
      [userId]
    );
    if (res.rows.length === 0) return [];
    const outfitIds = res.rows.map((r) => r.id);
    const itemsRes = await this.db.query<OutfitItemRow>(
      `SELECT outfit_id, item_id FROM outfit_items
       WHERE outfit_id = ANY($1)
       ORDER BY outfit_id ASC, position ASC`,
      [outfitIds]
    );
    const itemsMap = new Map<number, number[]>();
    for (const r of itemsRes.rows) {
      const list = itemsMap.get(r.outfit_id) ?? [];
      list.push(r.item_id);
      itemsMap.set(r.outfit_id, list);
    }
    return res.rows.map((r) => mapOutfit(r, itemsMap.get(r.id) ?? []));
  }

  async removeItem(itemId: number): Promise<void> {
    const affected = await this.db.query<{ outfit_id: number }>(
      `SELECT DISTINCT outfit_id FROM outfit_items WHERE item_id = $1`,
      [itemId]
    );
    await this.db.query(`DELETE FROM outfit_items WHERE item_id = $1`, [itemId]);
    for (const row of affected.rows) {
      const remaining = await this.db.query<{ item_id: number }>(
        `SELECT item_id FROM outfit_items WHERE outfit_id = $1 ORDER BY position ASC`,
        [row.outfit_id]
      );
      if (remaining.rows.length === 0) {
        await this.db.query(`DELETE FROM outfits WHERE id = $1`, [row.outfit_id]);
      } else {
        await this.db.query(`DELETE FROM outfit_items WHERE outfit_id = $1`, [row.outfit_id]);
        for (let i = 0; i < remaining.rows.length; i++) {
          await this.db.query(
            `INSERT INTO outfit_items (outfit_id, position, item_id) VALUES ($1, $2, $3)`,
            [row.outfit_id, i, remaining.rows[i].item_id]
          );
        }
      }
    }
  }
}
