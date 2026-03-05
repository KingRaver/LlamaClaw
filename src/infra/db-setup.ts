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

  // Session metadata store (replaces agents/{agentId}/sessions/sessions.json)
  await query(`
    CREATE TABLE IF NOT EXISTS sessions (
      id          BIGSERIAL   PRIMARY KEY,
      store_path  TEXT        NOT NULL,
      session_key TEXT        NOT NULL,
      entry       JSONB       NOT NULL,
      updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (store_path, session_key)
    )
  `);
  await query(`
    CREATE INDEX IF NOT EXISTS sessions_store_path_idx ON sessions (store_path)
  `);

  // Session transcript messages (replaces agents/{agentId}/sessions/{sessionId}.jsonl)
  await query(`
    CREATE TABLE IF NOT EXISTS messages (
      id          BIGSERIAL   PRIMARY KEY,
      session_id  TEXT        NOT NULL,
      store_path  TEXT        NOT NULL,
      role        TEXT        NOT NULL,
      content     JSONB       NOT NULL,
      raw         TEXT        NOT NULL DEFAULT '',
      created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
  await query(`
    CREATE INDEX IF NOT EXISTS messages_session_id_created_at_idx
      ON messages (session_id, created_at)
  `);

  // OAuth tokens (replaces credentials/oauth.json)
  await query(`
    CREATE TABLE IF NOT EXISTS oauth_tokens (
      id          SERIAL      PRIMARY KEY,
      provider    TEXT        NOT NULL,
      account_id  TEXT        NOT NULL DEFAULT 'default',
      access_token  TEXT,
      refresh_token TEXT,
      expires_at  TIMESTAMPTZ,
      scopes      TEXT,
      extra       JSONB       NOT NULL DEFAULT '{}',
      updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (provider, account_id)
    )
  `);

  // Auth profiles (replaces agents/{agentId}/agent/auth-profiles.json)
  await query(`
    CREATE TABLE IF NOT EXISTS auth_profiles (
      id          SERIAL      PRIMARY KEY,
      agent_id    TEXT        NOT NULL,
      profile_key TEXT        NOT NULL,
      data        JSONB       NOT NULL,
      cooldown_until TIMESTAMPTZ,
      updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (agent_id, profile_key)
    )
  `);

  // Vector memory tables — created only when the pgvector extension is available.
  // Enable with: CREATE EXTENSION IF NOT EXISTS vector; on Railway PostgreSQL.
  try {
    await query(`CREATE EXTENSION IF NOT EXISTS vector`);
    await query(`
      CREATE TABLE IF NOT EXISTS chunks_vec (
        id          TEXT        PRIMARY KEY,
        agent_id    TEXT        NOT NULL,
        source      TEXT        NOT NULL DEFAULT 'memory',
        path        TEXT        NOT NULL,
        start_line  INTEGER     NOT NULL DEFAULT 0,
        end_line    INTEGER     NOT NULL DEFAULT 0,
        hash        TEXT        NOT NULL,
        model       TEXT        NOT NULL,
        text        TEXT        NOT NULL,
        metadata    JSONB       NOT NULL DEFAULT '{}',
        updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    await query(`CREATE INDEX IF NOT EXISTS chunks_vec_agent_id_idx ON chunks_vec (agent_id)`);
    await query(`
      CREATE TABLE IF NOT EXISTS embedding_cache (
        provider      TEXT        NOT NULL,
        model         TEXT        NOT NULL,
        provider_key  TEXT        NOT NULL,
        hash          TEXT        NOT NULL,
        embedding     TEXT        NOT NULL,
        dims          INTEGER,
        updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (provider, model, provider_key, hash)
      )
    `);
  } catch {
    // pgvector extension not installed — skip vector tables.
    // Install via: CREATE EXTENSION vector; on Railway PostgreSQL.
  }
}
