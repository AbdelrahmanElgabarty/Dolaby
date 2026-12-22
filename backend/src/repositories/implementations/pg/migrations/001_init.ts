import { PgQueryable } from '../PgClient';

export interface PgMigration {
  id: string;
  sql: string;
}

export const PG_MIGRATIONS: PgMigration[] = [
  {
    id: '001_init',
    sql: `
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL DEFAULT '',
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        avatar_url TEXT,
        created_at TIMESTAMPTZ
      );

      CREATE TABLE IF NOT EXISTS refresh_tokens (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL UNIQUE,
        expires_at TIMESTAMPTZ NOT NULL,
        revoked_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ
      );
      CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user ON refresh_tokens (user_id);

      CREATE TABLE IF NOT EXISTS items (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        sub_category TEXT,
        color TEXT NOT NULL,
        season TEXT NOT NULL,
        fabric TEXT NOT NULL,
        brand TEXT,
        size TEXT,
        purchase_price NUMERIC(10, 2),
        purchase_date TEXT,
        condition TEXT,
        notes TEXT,
        is_archived BOOLEAN NOT NULL DEFAULT FALSE,
        original_photo_url TEXT,
        photo_url TEXT,
        thumbnail_url TEXT,
        photo_status TEXT NOT NULL DEFAULT 'none',
        photo_error TEXT,
        status TEXT NOT NULL DEFAULT 'clean',
        created_at TIMESTAMPTZ NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_items_user ON items (user_id);

      CREATE TABLE IF NOT EXISTS laundry_loads (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL,
        color_group TEXT NOT NULL,
        fabric_group TEXT NOT NULL,
        stage TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL
      );

      CREATE TABLE IF NOT EXISTS laundry_load_items (
        load_id INTEGER NOT NULL REFERENCES laundry_loads(id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        item_id INTEGER NOT NULL,
        PRIMARY KEY (load_id, position)
      );

      CREATE TABLE IF NOT EXISTS ironing_queue (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL,
        item_id INTEGER NOT NULL UNIQUE,
        fabric TEXT NOT NULL,
        instructions TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_ironing_queue_user ON ironing_queue (user_id);

      CREATE TABLE IF NOT EXISTS outfits (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL,
        name TEXT NOT NULL,
        occasion TEXT,
        season TEXT,
        created_at TIMESTAMPTZ NOT NULL
      );

      CREATE TABLE IF NOT EXISTS outfit_items (
        outfit_id INTEGER NOT NULL REFERENCES outfits(id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        item_id INTEGER NOT NULL,
        PRIMARY KEY (outfit_id, position)
      );

      CREATE TABLE IF NOT EXISTS wear_logs (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL,
        worn_on TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_wear_logs_user ON wear_logs (user_id, worn_on);

      CREATE TABLE IF NOT EXISTS wear_log_items (
        wear_log_id INTEGER NOT NULL REFERENCES wear_logs(id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        item_id INTEGER NOT NULL,
        PRIMARY KEY (wear_log_id, position)
      );

      CREATE TABLE IF NOT EXISTS recurring_tasks (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL,
        title TEXT NOT NULL,
        day_of_week TEXT NOT NULL,
        active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL
      );

      CREATE TABLE IF NOT EXISTS task_occurrences (
        id SERIAL PRIMARY KEY,
        recurring_task_id INTEGER NOT NULL REFERENCES recurring_tasks(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL,
        period_key TEXT NOT NULL,
        due_date TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'PENDING',
        created_at TIMESTAMPTZ NOT NULL,
        UNIQUE (recurring_task_id, period_key)
      );

      CREATE TABLE IF NOT EXISTS reminders (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL,
        occurrence_id INTEGER NOT NULL UNIQUE REFERENCES task_occurrences(id) ON DELETE CASCADE,
        message TEXT NOT NULL,
        is_read BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL
      );

      CREATE TABLE IF NOT EXISTS photo_jobs (
        id SERIAL PRIMARY KEY,
        item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        status TEXT NOT NULL DEFAULT 'pending',
        attempts INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        created_at TIMESTAMPTZ NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_photo_jobs_status ON photo_jobs (status, created_at);
    `,
  },
  {
    id: '002_photo_jobs_media',
    sql: `
      ALTER TABLE photo_jobs ADD COLUMN original_key TEXT;
      ALTER TABLE photo_jobs ADD COLUMN next_attempt_at TIMESTAMPTZ;
    `,
  },
  {
    id: '003_passkeys',
    sql: `
      CREATE TABLE IF NOT EXISTS passkeys (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        credential_id TEXT NOT NULL UNIQUE,
        public_key TEXT NOT NULL,
        counter INTEGER NOT NULL DEFAULT 0,
        transports TEXT,
        device_name TEXT NOT NULL DEFAULT 'Phone / Device',
        created_at TIMESTAMPTZ NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_passkeys_user ON passkeys (user_id);

      CREATE TABLE IF NOT EXISTS webauthn_challenges (
        id TEXT PRIMARY KEY,
        challenge TEXT NOT NULL,
        user_id INTEGER,
        purpose TEXT NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL
      );
    `,
  },
  {
    id: '004_visual_profile',
    sql: `
      ALTER TABLE items ADD COLUMN primary_hex TEXT;
      ALTER TABLE items ADD COLUMN secondary_hex TEXT;
      ALTER TABLE items ADD COLUMN color_temperature TEXT;
      ALTER TABLE items ADD COLUMN pattern TEXT;
      ALTER TABLE items ADD COLUMN fit TEXT;
      ALTER TABLE items ADD COLUMN formality INTEGER;
      ALTER TABLE items ADD COLUMN style_vibe TEXT;
    `,
  },
  {
    id: '005_login_attempts',
    sql: `
      CREATE TABLE IF NOT EXISTS login_attempts (
        email TEXT PRIMARY KEY,
        failures INTEGER NOT NULL DEFAULT 0,
        window_started_at TIMESTAMPTZ NOT NULL,
        locked_until TIMESTAMPTZ
      );
    `,
  },
];

export async function runPgMigrations(db: PgQueryable): Promise<void> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL
    );
  `);

  const applied = await db.query<{ id: string }>('SELECT id FROM schema_migrations');
  const appliedIds = new Set(applied.rows.map((r) => r.id));

  for (const migration of PG_MIGRATIONS) {
    if (appliedIds.has(migration.id)) continue;
    await db.query(migration.sql);
    await db.query('INSERT INTO schema_migrations (id, applied_at) VALUES ($1, $2)', [
      migration.id,
      new Date().toISOString(),
    ]);
  }
}
