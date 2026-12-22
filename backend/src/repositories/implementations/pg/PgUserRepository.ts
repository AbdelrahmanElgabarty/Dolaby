import { NewUser, User, UserChanges } from '../../../domain/entities/User';
import { ConflictError } from '../../../domain/errors/ConflictError';
import { IUserRepository } from '../../interfaces/IUserRepository';
import { PgQueryable } from './PgClient';

interface UserRow {
  id: number;
  name: string;
  email: string;
  password_hash: string;
  avatar_url: string | null;
}

const COLUMNS: Record<keyof UserChanges, string> = {
  name: 'name',
  email: 'email',
  passwordHash: 'password_hash',
  avatarUrl: 'avatar_url',
};

function mapUser(row: UserRow): User {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    passwordHash: row.password_hash,
    avatarUrl: row.avatar_url || null,
  };
}

function isUniqueViolation(err: unknown): boolean {
  const code = (err as { code?: string })?.code;
  return code === '23505';
}

export class PgUserRepository implements IUserRepository {
  constructor(private readonly db: PgQueryable) {}

  async create(user: NewUser): Promise<User> {
    try {
      const res = await this.db.query<UserRow>(
        `INSERT INTO users (name, email, password_hash, avatar_url)
         VALUES ($1, $2, $3, $4)
         RETURNING id, name, email, password_hash, avatar_url`,
        [user.name, user.email, user.passwordHash, user.avatarUrl ?? null]
      );
      return mapUser(res.rows[0]);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictError('Email is already registered');
      }
      throw error;
    }
  }

  async findByEmail(email: string): Promise<User | null> {
    const res = await this.db.query<UserRow>(
      'SELECT id, name, email, password_hash, avatar_url FROM users WHERE email = $1',
      [email]
    );
    return res.rows[0] ? mapUser(res.rows[0]) : null;
  }

  async findById(id: number): Promise<User | null> {
    const res = await this.db.query<UserRow>(
      'SELECT id, name, email, password_hash, avatar_url FROM users WHERE id = $1',
      [id]
    );
    return res.rows[0] ? mapUser(res.rows[0]) : null;
  }

  async update(id: number, changes: UserChanges): Promise<User | null> {
    const fields = (Object.keys(COLUMNS) as (keyof UserChanges)[]).filter(
      (field) => changes[field] !== undefined
    );
    if (fields.length === 0) return this.findById(id);

    const assignments = fields.map((field, idx) => `${COLUMNS[field]} = $${idx + 1}`).join(', ');
    const values: unknown[] = fields.map((field) => changes[field]);
    values.push(id);

    try {
      const res = await this.db.query<UserRow>(
        `UPDATE users SET ${assignments} WHERE id = $${values.length}
         RETURNING id, name, email, password_hash, avatar_url`,
        values
      );
      return res.rows[0] ? mapUser(res.rows[0]) : null;
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictError('Email is already registered');
      }
      throw error;
    }
  }
}
