import 'dotenv/config';
import Database from 'better-sqlite3';
import { createApp } from './app';
import { SystemClock } from './domain/Clock';
import { createPgPool } from './repositories/implementations/pg/PgClient';
import { runPgMigrations } from './repositories/implementations/pg/migrations/001_init';
import { createRecurringModule } from './services/recurring/recurringModule';

const port = process.env.PORT || 3000;
const intervalMinutes = Number(
  process.env.RECURRING_CHECK_INTERVAL_MINUTES ?? '60'
);

if (!Number.isSafeInteger(intervalMinutes) || intervalMinutes < 1) {
  throw new Error('RECURRING_CHECK_INTERVAL_MINUTES must be a positive integer');
}

async function start(): Promise<void> {
  const clock = new SystemClock();
  const databaseUrl = process.env.DATABASE_URL;

  const pg = databaseUrl
    ? createPgPool(databaseUrl, process.env.PG_SSL !== 'false')
    : undefined;
  const db = pg ? undefined : new Database(process.env.DATABASE_PATH ?? './closet.sqlite');

  if (pg) {
    await runPgMigrations(pg);
  } else if (db) {
    db.pragma('foreign_keys = ON');
  }

  const recurring = createRecurringModule({
    clock,
    db,
    pg,
    enableDemoRoutes: process.env.ENABLE_DEMO_ROUTES === 'true',
    intervalMs: intervalMinutes * 60 * 1000,
    logger: { error: (message, error) => console.error(message, error) },
  });

  const app = createApp({ clock, recurring, db, pg });
  const mediaWorker = app.locals.mediaWorker as { start: () => void; stop: () => void } | undefined;
  const server = app.listen(port, () => {
    console.log(`Server running on port ${port} (${pg ? 'postgres' : 'sqlite'})`);
    recurring.scheduler.start();
    mediaWorker?.start();
  });

  const shutdown = () => {
    recurring.scheduler.stop();
    mediaWorker?.stop();
    server.close(async () => {
      if (pg) await pg.end();
      if (db) db.close();
    });
  };

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
