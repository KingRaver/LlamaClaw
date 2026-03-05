/**
 * Cloud config backend for Railway deployment.
 *
 * Replaces file-based config I/O with PostgreSQL when DATABASE_URL is set.
 * Used by the gateway startup to hydrate the in-memory runtime config snapshot
 * before any loadConfig() calls, ensuring consistent reads without file I/O.
 */

import { isDbAvailable, query } from "../infra/db.js";
import { applyMergePatch } from "./merge-patch.js";
import type { OpenClawConfig } from "./types.js";

/**
 * Load structured config overrides from the `config_entries` DB table.
 * Each row is a top-level config key mapped to a JSONB value.
 * Returns {} if the DB is not available or the table is empty.
 */
export async function loadConfigFromDb(): Promise<Partial<OpenClawConfig>> {
  if (!isDbAvailable()) {
    return {};
  }
  try {
    const result = await query<{ key: string; value: unknown }>(
      "SELECT key, value FROM config_entries",
    );
    if (result.rows.length === 0) {
      return {};
    }
    let merged: Partial<OpenClawConfig> = {};
    for (const row of result.rows) {
      if (typeof row.value === "object" && row.value !== null) {
        merged = applyMergePatch(merged, {
          [row.key]: row.value,
        }) as Partial<OpenClawConfig>;
      }
    }
    return merged;
  } catch {
    // DB not reachable yet — return empty and let startup proceed
    return {};
  }
}

/**
 * Persist a config patch to the `config_entries` DB table.
 * Each top-level key becomes a separate row (upsert).
 */
export async function updateConfigInDb(patch: Partial<OpenClawConfig>): Promise<void> {
  if (!isDbAvailable()) {
    return;
  }
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) {
      continue;
    }
    await query(
      `INSERT INTO config_entries (key, value, updated_at)
         VALUES ($1, $2, now())
       ON CONFLICT (key)
       DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
      [key, JSON.stringify(value)],
    );
  }
}

/**
 * Default Railway bindings: route all messages to the "main" agent.
 * Injected when no bindings exist in DB config.
 */
const DEFAULT_RAILWAY_BINDINGS: OpenClawConfig["bindings"] = [
  { match: { channel: "telegram" }, agentId: "main" },
  { match: { channel: "whatsapp" }, agentId: "main" },
  { match: { channel: "slack" }, agentId: "main" },
  { match: { channel: "discord" }, agentId: "main" },
];

/**
 * Build a full Railway config object by merging:
 *   1. DB config_entries overrides (structured settings persisted at runtime)
 *   2. Default agent bindings (when none are configured)
 *
 * Channel tokens (TELEGRAM_BOT_TOKEN etc.) and gateway auth (LLAMACLAW_GATEWAY_TOKEN)
 * are read directly from env by the channel plugins and gateway auth resolver —
 * they do NOT need to be in the config object.
 *
 * Call this at gateway startup before any loadConfig() calls.
 * Returns the merged config to be passed to setRuntimeConfigSnapshot().
 */
export async function buildRailwayConfig(base: OpenClawConfig = {}): Promise<OpenClawConfig> {
  const dbOverrides = await loadConfigFromDb();
  const merged = applyMergePatch(base, dbOverrides) as OpenClawConfig;

  // Inject default bindings if none are configured
  if (!merged.bindings || merged.bindings.length === 0) {
    return applyMergePatch(merged, { bindings: DEFAULT_RAILWAY_BINDINGS }) as OpenClawConfig;
  }

  return merged;
}
