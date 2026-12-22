import { PgQueryable } from './PgClient';

export interface RefreshTokenRecord {
  id: number;
  userId: number;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
}

export interface IRefreshTokenRepository {
  create(userId: number, tokenHash: string, expiresAt: Date): Promise<RefreshTokenRecord>;
  findByTokenHash(tokenHash: string): Promise<RefreshTokenRecord | null>;
  revokeByTokenHash(tokenHash: string, revokedAt: Date): Promise<void>;
  revokeAllForUser(userId: number, revokedAt: Date): Promise<void>;
}

interface RefreshTokenRow {
  id: number;
  user_id: number;
  token_hash: string;
  expires_at: string | Date;
  revoked_at: string | Date | null;
}

function mapRow(row: RefreshTokenRow): RefreshTokenRecord {
  return {
    id: row.id,
    userId: row.user_id,
    tokenHash: row.token_hash,
    expiresAt: new Date(row.expires_at),
    revokedAt: row.revoked_at ? new Date(row.revoked_at) : null,
  };
}

export class InMemoryRefreshTokenRepository implements IRefreshTokenRepository {
  private records: RefreshTokenRecord[] = [];
  private nextId = 1;

  async create(userId: number, tokenHash: string, expiresAt: Date): Promise<RefreshTokenRecord> {
    const rec: RefreshTokenRecord = {
      id: this.nextId++,
      userId,
      tokenHash,
      expiresAt,
      revokedAt: null,
    };
    this.records.push(rec);
    return rec;
  }

  async findByTokenHash(tokenHash: string): Promise<RefreshTokenRecord | null> {
    return this.records.find((r) => r.tokenHash === tokenHash) ?? null;
  }

  async revokeByTokenHash(tokenHash: string, revokedAt: Date): Promise<void> {
    const rec = this.records.find((r) => r.tokenHash === tokenHash);
    if (rec && !rec.revokedAt) rec.revokedAt = revokedAt;
  }

  async revokeAllForUser(userId: number, revokedAt: Date): Promise<void> {
    for (const rec of this.records) {
      if (rec.userId === userId && !rec.revokedAt) rec.revokedAt = revokedAt;
    }
  }
}

export class PgRefreshTokenRepository implements IRefreshTokenRepository {
  constructor(private readonly db: PgQueryable) {}

  async create(userId: number, tokenHash: string, expiresAt: Date): Promise<RefreshTokenRecord> {
    const res = await this.db.query<RefreshTokenRow>(
      `INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
       VALUES ($1, $2, $3)
       RETURNING id, user_id, token_hash, expires_at, revoked_at`,
      [userId, tokenHash, expiresAt.toISOString()]
    );
    return mapRow(res.rows[0]);
  }

  async findByTokenHash(tokenHash: string): Promise<RefreshTokenRecord | null> {
    const res = await this.db.query<RefreshTokenRow>(
      `SELECT id, user_id, token_hash, expires_at, revoked_at
       FROM refresh_tokens WHERE token_hash = $1`,
      [tokenHash]
    );
    return res.rows[0] ? mapRow(res.rows[0]) : null;
  }

  async revokeByTokenHash(tokenHash: string, revokedAt: Date): Promise<void> {
    await this.db.query(
      `UPDATE refresh_tokens SET revoked_at = $1 WHERE token_hash = $2 AND revoked_at IS NULL`,
      [revokedAt.toISOString(), tokenHash]
    );
  }

  async revokeAllForUser(userId: number, revokedAt: Date): Promise<void> {
    await this.db.query(
      `UPDATE refresh_tokens SET revoked_at = $1 WHERE user_id = $2 AND revoked_at IS NULL`,
      [revokedAt.toISOString(), userId]
    );
  }
}
