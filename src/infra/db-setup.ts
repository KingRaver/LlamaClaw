import { isDbAvailable, query } from "./db.js";

/**
 * Idempotent schema setup for Railway PostgreSQL.
 * Creates all tables needed for cloud operation.
 * Safe to call on every startup — uses CREATE TABLE IF NOT EXISTS.
 */
export async function ensureDbSchema(): Promise<void> {
  if (!isDbAvailable()) {
    return;
  }

  // Key-value store for structured config (replaces llamaclaw.json sections)
  await query(`
    CREATE TABLE IF NOT EXISTS config_entries (
      key         TEXT        PRIMARY KEY,
      value       JSONB       NOT NULL,
      updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);

  // Per-channel credentials and settings (replaces config channels.* sections)
  await query(`
    CREATE TABLE IF NOT EXISTS channel_configs (
      id          SERIAL      PRIMARY KEY,
      channel_id  TEXT        NOT NULL,
      account_id  TEXT        NOT NULL DEFAULT 'default',
      enabled     BOOLEAN     NOT NULL DEFAULT false,
      config      JSONB       NOT NULL DEFAULT '{}',
      created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (channel_id, account_id)
    )
  `);
}
