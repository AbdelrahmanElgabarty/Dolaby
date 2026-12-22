import { Pool, PoolConfig } from 'pg';

export interface PgQueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number | null;
}

export interface PgQueryable {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<PgQueryResult<T>>;
}

export function createPgPool(connectionString: string, ssl?: boolean): Pool {
  const config: PoolConfig = {
    connectionString,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  };
  if (ssl) {
    config.ssl = { rejectUnauthorized: false };
  }
  return new Pool(config);
}
