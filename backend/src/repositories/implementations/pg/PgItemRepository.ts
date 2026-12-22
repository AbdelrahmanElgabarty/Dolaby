import { ColorTemperature, Item, NewItem, PhotoStatus } from '../../../domain/entities/Item';
import { ItemStatus } from '../../../domain/enums/ItemStatus';
import { IItemRepository, ItemFilter, ItemPatch } from '../../interfaces/IItemRepository';
import { PgQueryable } from './PgClient';

interface ItemRow {
  id: number;
  user_id: number;
  name: string;
  category: string;
  sub_category: string | null;
  color: string;
  season: string;
  fabric: string;
  brand: string | null;
  size: string | null;
  purchase_price: string | number | null;
  purchase_date: string | null;
  condition: string | null;
  notes: string | null;
  is_archived: boolean;
  original_photo_url: string | null;
  photo_url: string | null;
  thumbnail_url: string | null;
  photo_status: string;
  photo_error: string | null;
  primary_hex: string | null;
  secondary_hex: string | null;
  color_temperature: string | null;
  pattern: string | null;
  fit: string | null;
  formality: number | null;
  style_vibe: string | null;
  status: string;
  created_at: string | Date;
}

function mapItem(row: ItemRow): Item {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    category: row.category,
    subCategory: row.sub_category ?? undefined,
    color: row.color,
    season: row.season,
    fabric: row.fabric,
    brand: row.brand ?? undefined,
    size: row.size ?? undefined,
    purchasePrice: row.purchase_price !== null && row.purchase_price !== undefined ? Number(row.purchase_price) : undefined,
    purchaseDate: row.purchase_date ?? undefined,
    condition: row.condition ?? undefined,
    notes: row.notes ?? undefined,
    isArchived: row.is_archived,
    originalPhotoUrl: row.original_photo_url ?? undefined,
    photoUrl: row.photo_url ?? undefined,
    thumbnailUrl: row.thumbnail_url ?? undefined,
    photoStatus: (row.photo_status as PhotoStatus) ?? 'none',
    photoError: row.photo_error ?? undefined,
    primaryHex: row.primary_hex ?? undefined,
    secondaryHex: row.secondary_hex ?? undefined,
    colorTemperature: (row.color_temperature as ColorTemperature) ?? undefined,
    pattern: row.pattern ?? undefined,
    fit: row.fit ?? undefined,
    formality: row.formality !== null && row.formality !== undefined ? Number(row.formality) : undefined,
    styleVibe: row.style_vibe ?? undefined,
    status: row.status as ItemStatus,
    createdAt: new Date(row.created_at),
  };
}

const PATCH_COLUMNS: Record<keyof ItemPatch, string> = {
  name: 'name',
  category: 'category',
  subCategory: 'sub_category',
  color: 'color',
  season: 'season',
  fabric: 'fabric',
  brand: 'brand',
  size: 'size',
  purchasePrice: 'purchase_price',
  purchaseDate: 'purchase_date',
  condition: 'condition',
  notes: 'notes',
  isArchived: 'is_archived',
  originalPhotoUrl: 'original_photo_url',
  photoUrl: 'photo_url',
  thumbnailUrl: 'thumbnail_url',
  photoStatus: 'photo_status',
  photoError: 'photo_error',
  primaryHex: 'primary_hex',
  secondaryHex: 'secondary_hex',
  colorTemperature: 'color_temperature',
  pattern: 'pattern',
  fit: 'fit',
  formality: 'formality',
  styleVibe: 'style_vibe',
};

export class PgItemRepository implements IItemRepository {
  constructor(private readonly db: PgQueryable) {}

  async create(data: NewItem): Promise<Item> {
    const res = await this.db.query<ItemRow>(
      `INSERT INTO items (
        user_id, name, category, sub_category, color, season, fabric,
        brand, size, purchase_price, purchase_date, condition, notes,
        is_archived, original_photo_url, photo_url, thumbnail_url, photo_status, photo_error,
        status, created_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7,
        $8, $9, $10, $11, $12, $13,
        $14, $15, $16, $17, $18, $19,
        $20, $21
      ) RETURNING *`,
      [
        data.userId,
        data.name,
        data.category,
        data.subCategory ?? null,
        data.color,
        data.season,
        data.fabric,
        data.brand ?? null,
        data.size ?? null,
        data.purchasePrice ?? null,
        data.purchaseDate ?? null,
        data.condition ?? null,
        data.notes ?? null,
        data.isArchived ?? false,
        data.originalPhotoUrl ?? null,
        data.photoUrl ?? null,
        data.thumbnailUrl ?? null,
        data.photoStatus ?? 'none',
        data.photoError ?? null,
        ItemStatus.CLEAN,
        new Date().toISOString(),
      ]
    );
    return mapItem(res.rows[0]);
  }

  async findAll(userId: number, filter: ItemFilter = {}): Promise<Item[]> {
    const clauses: string[] = ['user_id = $1'];
    const params: unknown[] = [userId];

    if (!filter.includeArchived) {
      clauses.push('is_archived = FALSE');
    }
    if (filter.category) {
      params.push(filter.category);
      clauses.push(`LOWER(category) = LOWER($${params.length})`);
    }
    if (filter.color) {
      params.push(`%${filter.color}%`);
      clauses.push(`LOWER(color) LIKE LOWER($${params.length})`);
    }
    if (filter.fabric) {
      params.push(`%${filter.fabric}%`);
      clauses.push(`LOWER(fabric) LIKE LOWER($${params.length})`);
    }
    if (filter.season) {
      params.push(filter.season);
      clauses.push(`(LOWER(season) = LOWER($${params.length}) OR LOWER(season) = 'all season')`);
    }
    if (filter.status) {
      params.push(filter.status);
      clauses.push(`status = $${params.length}`);
    }

    const res = await this.db.query<ItemRow>(
      `SELECT * FROM items WHERE ${clauses.join(' AND ')} ORDER BY id ASC`,
      params
    );
    return res.rows.map(mapItem);
  }

  async findById(id: number): Promise<Item | null> {
    const res = await this.db.query<ItemRow>('SELECT * FROM items WHERE id = $1', [id]);
    return res.rows[0] ? mapItem(res.rows[0]) : null;
  }

  async findAwaitingRedraw(limit: number, allowedUserIds?: number[]): Promise<Item[]> {
    if (allowedUserIds && allowedUserIds.length === 0) return [];
    const res = allowedUserIds
      ? await this.db.query<ItemRow>(
          `SELECT * FROM items
           WHERE original_photo_url IS NOT NULL
             AND photo_status = 'ready'
             AND photo_url NOT LIKE '%/redrawn-%'
             AND user_id = ANY($2::int[])
           ORDER BY id ASC LIMIT $1`,
          [limit, allowedUserIds]
        )
      : await this.db.query<ItemRow>(
          `SELECT * FROM items
           WHERE original_photo_url IS NOT NULL AND photo_status = 'ready' AND photo_url NOT LIKE '%/redrawn-%'
           ORDER BY id ASC LIMIT $1`,
          [limit]
        );
    return res.rows.map(mapItem);
  }

  async updateStatus(id: number, status: ItemStatus): Promise<Item | null> {
    const res = await this.db.query<ItemRow>(
      'UPDATE items SET status = $1 WHERE id = $2 RETURNING *',
      [status, id]
    );
    return res.rows[0] ? mapItem(res.rows[0]) : null;
  }

  async update(id: number, patch: ItemPatch): Promise<Item | null> {
    const keys = (Object.keys(PATCH_COLUMNS) as (keyof ItemPatch)[]).filter(
      (k) => patch[k] !== undefined
    );
    if (keys.length === 0) return this.findById(id);

    const assignments = keys.map((k, idx) => `${PATCH_COLUMNS[k]} = $${idx + 1}`).join(', ');
    const values = keys.map((k) => patch[k] ?? null);
    values.push(id);

    const res = await this.db.query<ItemRow>(
      `UPDATE items SET ${assignments} WHERE id = $${values.length} RETURNING *`,
      values
    );
    return res.rows[0] ? mapItem(res.rows[0]) : null;
  }

  async delete(id: number): Promise<boolean> {
    const res = await this.db.query('DELETE FROM items WHERE id = $1', [id]);
    return (res.rowCount ?? 0) > 0;
  }
}
