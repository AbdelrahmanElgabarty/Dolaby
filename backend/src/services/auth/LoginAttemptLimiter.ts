import { Clock, SystemClock } from '../../domain/Clock';
import { TooManyRequestsError } from '../../domain/errors/AppError';
import { PgQueryable } from '../../repositories/implementations/pg/PgClient';

const MAX_FAILURES = 5;
const WINDOW_MS = 15 * 60 * 1000;
const LOCK_MS = 15 * 60 * 1000;
const LOCK_MESSAGE = 'Too many failed login attempts. Please wait 15 minutes and try again';

export interface ILoginAttemptLimiter {
  assertNotLocked(email: string): Promise<void>;
  recordFailure(email: string): Promise<void>;
  clear(email: string): Promise<void>;
}

interface AttemptEntry {
  failures: number;
  windowStartedAt: number;
  lockedUntil: number | null;
}

export class InMemoryLoginAttemptLimiter implements ILoginAttemptLimiter {
  private readonly entries = new Map<string, AttemptEntry>();

  constructor(private readonly clock: Clock = new SystemClock()) {}

  async assertNotLocked(email: string): Promise<void> {
    const entry = this.entries.get(email);
    if (!entry) return;
    const now = this.clock.now().getTime();
    if (entry.lockedUntil && entry.lockedUntil > now) {
      throw new TooManyRequestsError(LOCK_MESSAGE);
    }
    if (now - entry.windowStartedAt >= WINDOW_MS && (!entry.lockedUntil || entry.lockedUntil <= now)) {
      this.entries.delete(email);
    }
  }

  async recordFailure(email: string): Promise<void> {
    const now = this.clock.now().getTime();
    const existing = this.entries.get(email);
    if (!existing || now - existing.windowStartedAt >= WINDOW_MS) {
      this.entries.set(email, {
        failures: 1,
        windowStartedAt: now,
        lockedUntil: null,
      });
      return;
    }
    const nextFailures = existing.failures + 1;
    this.entries.set(email, {
      failures: nextFailures,
      windowStartedAt: existing.windowStartedAt,
      lockedUntil: nextFailures >= MAX_FAILURES ? now + LOCK_MS : null,
    });
  }

  async clear(email: string): Promise<void> {
    this.entries.delete(email);
  }
}

interface LoginAttemptRow {
  email: string;
  failures: number;
  window_started_at: string | Date;
  locked_until: string | Date | null;
}

/**
 * Postgres-backed per-account login throttling so limits hold across
 * stateless serverless instances (F3).
 */
export class PgLoginAttemptLimiter implements ILoginAttemptLimiter {
  constructor(
    private readonly db: PgQueryable,
    private readonly clock: Clock = new SystemClock()
  ) {}

  async assertNotLocked(email: string): Promise<void> {
    const res = await this.db.query<LoginAttemptRow>(
      `SELECT email, failures, window_started_at, locked_until FROM login_attempts WHERE email = $1`,
      [email]
    );
    const row = res.rows[0];
    if (!row) return;
    const now = this.clock.now().getTime();
    const lockedUntil = row.locked_until ? new Date(row.locked_until).getTime() : null;
    if (lockedUntil && lockedUntil > now) {
      throw new TooManyRequestsError(LOCK_MESSAGE);
    }
  }

  async recordFailure(email: string): Promise<void> {
    const nowDate = this.clock.now();
    const now = nowDate.getTime();
    const res = await this.db.query<LoginAttemptRow>(
      `SELECT email, failures, window_started_at, locked_until FROM login_attempts WHERE email = $1`,
      [email]
    );
    const row = res.rows[0];
    if (!row || now - new Date(row.window_started_at).getTime() >= WINDOW_MS) {
      await this.db.query(
        `INSERT INTO login_attempts (email, failures, window_started_at, locked_until)
         VALUES ($1, 1, $2, NULL)
         ON CONFLICT (email) DO UPDATE
           SET failures = 1, window_started_at = $2, locked_until = NULL`,
        [email, nowDate.toISOString()]
      );
      return;
    }

    const nextFailures = Number(row.failures) + 1;
    const lockedUntil = nextFailures >= MAX_FAILURES ? new Date(now + LOCK_MS).toISOString() : null;
    await this.db.query(
      `UPDATE login_attempts SET failures = $2, locked_until = $3 WHERE email = $1`,
      [email, nextFailures, lockedUntil]
    );
  }

  async clear(email: string): Promise<void> {
    await this.db.query(`DELETE FROM login_attempts WHERE email = $1`, [email]);
  }
}
