import pg from "pg";

const { Pool } = pg;

let _pool: pg.Pool | null = null;

export function isDbAvailable(): boolean {
  return Boolean(process.env.DATABASE_URL);
}

function getPool(): pg.Pool {
  if (!_pool) {
    if (!process.env.DATABASE_URL) {
      throw new Error("DATABASE_URL is not set — PostgreSQL not available");
    }
    _pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      ssl:
        process.env.DATABASE_URL?.includes("localhost") ||
        process.env.DATABASE_URL?.includes("127.0.0.1")
          ? false
          : { rejectUnauthorized: false },
    });
    _pool.on("error", (err) => {
      // Swallow idle client errors — pool auto-removes broken clients
      process.stderr.write(`[db] pool error: ${err.message}\n`);
    });
  }
  return _pool;
}

export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(
  sql: string,
  params?: unknown[],
): Promise<pg.QueryResult<T>> {
  return getPool().query<T>(sql, params);
}

export async function getClient(): Promise<pg.PoolClient> {
  return getPool().connect();
}

/** Drain the pool on shutdown. Safe to call multiple times. */
export async function closeDb(): Promise<void> {
  if (_pool) {
    await _pool.end();
    _pool = null;
  }
}
