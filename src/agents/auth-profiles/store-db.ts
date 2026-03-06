import { isDbAvailable, query } from "../../infra/db.js";
import { AUTH_STORE_VERSION, log } from "./constants.js";
import type { AuthProfileCredential, AuthProfileStore, ProfileUsageStats } from "./types.js";

const AUTH_META_VERSION_KEY = "__meta__:version";
const AUTH_META_ORDER_KEY = "__meta__:order";
const AUTH_META_LAST_GOOD_KEY = "__meta__:last_good";

export const CREDENTIAL_DB_ENCRYPTION_KEY_ENV = "LLAMACLAW_CREDENTIALS_DB_KEY";

type AuthProfileRow = {
  profile_key: string;
  data_plain: string;
  cooldown_until: string | Date | null;
};

type OAuthTokenRow = {
  provider: string;
  account_id: string;
  access_plain: string | null;
  refresh_plain: string | null;
  scopes_plain: string | null;
  extra_plain: string | null;
  expires_at: string | Date | null;
};

let warnedMissingEncryptionKey = false;

export function resolveCredentialDbEncryptionKey(
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  const candidates = [
    env[CREDENTIAL_DB_ENCRYPTION_KEY_ENV],
    env.OPENCLAW_CREDENTIALS_DB_KEY,
    env.CLAWDBOT_CREDENTIALS_DB_KEY,
    env.LLAMACLAW_GATEWAY_TOKEN,
  ];
  for (const candidate of candidates) {
    if (typeof candidate !== "string") {
      continue;
    }
    const trimmed = candidate.trim();
    if (trimmed) {
      return trimmed;
    }
  }
  return undefined;
}

function warnMissingEncryptionKey(): void {
  if (warnedMissingEncryptionKey) {
    return;
  }
  warnedMissingEncryptionKey = true;
  log.warn(
    `credential DB encryption key is missing; set ${CREDENTIAL_DB_ENCRYPTION_KEY_ENV} or LLAMACLAW_GATEWAY_TOKEN`,
  );
}

function toEpochMs(value: string | Date | null | undefined): number | undefined {
  if (!value) {
    return undefined;
  }
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : undefined;
  }
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : undefined;
}

function toIsoTimestamp(value: number | undefined): string | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return null;
  }
  return new Date(value).toISOString();
}

function parseJsonRecord(raw: string | null | undefined): Record<string, unknown> | null {
  if (typeof raw !== "string") {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  try {
    const parsed = JSON.parse(trimmed);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

function coerceAuthProfileCredential(value: unknown): AuthProfileCredential | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const type = record.type;
  const provider = record.provider;
  if (
    (type !== "api_key" && type !== "oauth" && type !== "token") ||
    typeof provider !== "string" ||
    provider.trim().length === 0
  ) {
    return null;
  }
  return record as AuthProfileCredential;
}

function normalizeUsageStats(value: unknown): ProfileUsageStats | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }
  return { ...(value as ProfileUsageStats) };
}

function sanitizeCredentialForPersistence(
  credential: AuthProfileCredential,
): AuthProfileCredential {
  if (credential.type === "api_key" && credential.keyRef && credential.key !== undefined) {
    const sanitized = { ...credential } as Record<string, unknown>;
    delete sanitized.key;
    return sanitized as AuthProfileCredential;
  }
  if (credential.type === "token" && credential.tokenRef && credential.token !== undefined) {
    const sanitized = { ...credential } as Record<string, unknown>;
    delete sanitized.token;
    return sanitized as AuthProfileCredential;
  }
  return credential;
}

function sanitizeUsageStatsForPersistence(
  stats: ProfileUsageStats | undefined,
): ProfileUsageStats | undefined {
  if (!stats) {
    return undefined;
  }
  const sanitized: ProfileUsageStats = { ...stats };
  delete sanitized.cooldownUntil;
  return Object.keys(sanitized).length > 0 ? sanitized : undefined;
}

function parseDbAuthPayload(params: {
  profileKey: string;
  dataPlain: string;
  cooldownUntil: string | Date | null;
}):
  | { kind: "meta"; key: string; value: unknown }
  | {
      kind: "profile";
      profileKey: string;
      credential: AuthProfileCredential;
      usage?: ProfileUsageStats;
    }
  | null {
  const parsed = parseJsonRecord(params.dataPlain);
  if (!parsed) {
    return null;
  }

  if (parsed["kind"] === "meta") {
    const metaKey = typeof parsed["key"] === "string" ? parsed["key"] : "";
    return {
      kind: "meta",
      key: metaKey,
      value: parsed["value"],
    };
  }

  if (parsed["kind"] === "profile") {
    const credential = coerceAuthProfileCredential(parsed["credential"]);
    if (!credential) {
      return null;
    }
    const usage = normalizeUsageStats(parsed["usage"]);
    const cooldownUntilMs = toEpochMs(params.cooldownUntil);
    if (typeof cooldownUntilMs === "number") {
      (usage ?? ({} as ProfileUsageStats)).cooldownUntil = cooldownUntilMs;
    }
    return {
      kind: "profile",
      profileKey: params.profileKey,
      credential,
      usage,
    };
  }

  // Compatibility path for older/plain rows.
  const credential = coerceAuthProfileCredential(parsed);
  if (!credential) {
    return null;
  }
  const usage: ProfileUsageStats = {};
  const cooldownUntilMs = toEpochMs(params.cooldownUntil);
  if (typeof cooldownUntilMs === "number") {
    usage.cooldownUntil = cooldownUntilMs;
  }
  return {
    kind: "profile",
    profileKey: params.profileKey,
    credential,
    usage: Object.keys(usage).length > 0 ? usage : undefined,
  };
}

function resolveOAuthAccountId(params: {
  profileId: string;
  provider: string;
  fallbackAccountId?: string;
}): string {
  const prefix = `${params.provider}:`;
  if (params.profileId.startsWith(prefix)) {
    const suffix = params.profileId.slice(prefix.length).trim();
    if (suffix) {
      return suffix;
    }
  }
  const fallback = params.fallbackAccountId?.trim();
  return fallback || "default";
}

function buildOAuthProfileId(provider: string, accountId: string): string {
  const normalizedProvider = provider.trim();
  const normalizedAccount = accountId.trim() || "default";
  return `${normalizedProvider}:${normalizedAccount}`;
}

async function loadAuthProfileRows(params: {
  storeKey: string;
  encryptionKey?: string;
}): Promise<AuthProfileRow[]> {
  const encrypted = params.encryptionKey;
  try {
    if (encrypted) {
      const result = await query<AuthProfileRow>(
        `SELECT profile_key,
                CASE
                  WHEN jsonb_typeof(data) = 'object' AND data ? 'enc'
                    THEN pgp_sym_decrypt(decode(data->>'enc', 'base64')::bytea, $2::text)
                  ELSE data::text
                END AS data_plain,
                cooldown_until
         FROM auth_profiles
         WHERE agent_id = $1
         ORDER BY profile_key ASC`,
        [params.storeKey, encrypted],
      );
      return result.rows;
    }

    const result = await query<AuthProfileRow>(
      `SELECT profile_key,
              data::text AS data_plain,
              cooldown_until
       FROM auth_profiles
       WHERE agent_id = $1
       ORDER BY profile_key ASC`,
      [params.storeKey],
    );
    return result.rows;
  } catch (err) {
    log.warn("failed loading auth profile rows from DB", {
      storeKey: params.storeKey,
      err: err instanceof Error ? err.message : String(err),
    });
    return [];
  }
}

async function loadOAuthTokenRows(params: { encryptionKey?: string }): Promise<OAuthTokenRow[]> {
  const encrypted = params.encryptionKey;
  try {
    if (encrypted) {
      const result = await query<OAuthTokenRow>(
        `SELECT provider,
                account_id,
                CASE
                  WHEN access_token IS NULL OR access_token = '' THEN NULL
                  WHEN access_token LIKE 'enc:%'
                    THEN pgp_sym_decrypt(decode(substr(access_token, 5), 'base64')::bytea, $1::text)
                  ELSE access_token
                END AS access_plain,
                CASE
                  WHEN refresh_token IS NULL OR refresh_token = '' THEN NULL
                  WHEN refresh_token LIKE 'enc:%'
                    THEN pgp_sym_decrypt(decode(substr(refresh_token, 5), 'base64')::bytea, $1::text)
                  ELSE refresh_token
                END AS refresh_plain,
                CASE
                  WHEN scopes IS NULL OR scopes = '' THEN NULL
                  WHEN scopes LIKE 'enc:%'
                    THEN pgp_sym_decrypt(decode(substr(scopes, 5), 'base64')::bytea, $1::text)
                  ELSE scopes
                END AS scopes_plain,
                CASE
                  WHEN jsonb_typeof(extra) = 'object' AND extra ? 'enc'
                    THEN pgp_sym_decrypt(decode(extra->>'enc', 'base64')::bytea, $1::text)
                  ELSE extra::text
                END AS extra_plain,
                expires_at
         FROM oauth_tokens`,
        [encrypted],
      );
      return result.rows;
    }

    const result = await query<OAuthTokenRow>(
      `SELECT provider,
              account_id,
              access_token AS access_plain,
              refresh_token AS refresh_plain,
              scopes AS scopes_plain,
              extra::text AS extra_plain,
              expires_at
       FROM oauth_tokens`,
    );
    return result.rows;
  } catch (err) {
    log.warn("failed loading oauth token rows from DB", {
      err: err instanceof Error ? err.message : String(err),
    });
    return [];
  }
}

function mergeOAuthRowsIntoStore(params: { rows: OAuthTokenRow[]; store: AuthProfileStore }): void {
  for (const row of params.rows) {
    const provider = row.provider?.trim();
    if (!provider) {
      continue;
    }
    const access = row.access_plain?.trim();
    const refresh = row.refresh_plain?.trim();
    const expires = toEpochMs(row.expires_at);
    if (!access || !refresh || typeof expires !== "number") {
      continue;
    }

    const extra = parseJsonRecord(row.extra_plain) ?? {};
    const profileId = buildOAuthProfileId(provider, row.account_id || "default");
    const fromOauthRow: AuthProfileCredential = {
      type: "oauth",
      provider,
      access,
      refresh,
      expires,
      ...(typeof extra["enterpriseUrl"] === "string"
        ? { enterpriseUrl: extra["enterpriseUrl"] }
        : {}),
      ...(typeof extra["projectId"] === "string" ? { projectId: extra["projectId"] } : {}),
      ...(typeof extra["accountId"] === "string" ? { accountId: extra["accountId"] } : {}),
      ...(typeof extra["clientId"] === "string" ? { clientId: extra["clientId"] } : {}),
      ...(typeof extra["email"] === "string" ? { email: extra["email"] } : {}),
    };

    const existing = params.store.profiles[profileId];
    if (!existing || existing.type !== "oauth") {
      params.store.profiles[profileId] = fromOauthRow;
      continue;
    }
    const existingExpiry = typeof existing.expires === "number" ? existing.expires : -1;
    if (fromOauthRow.expires > existingExpiry) {
      params.store.profiles[profileId] = fromOauthRow;
    }
  }
}

export async function loadAuthProfileStoreFromDb(params: {
  storeKey: string;
  includeOAuthTokens?: boolean;
  encryptionKey?: string;
}): Promise<AuthProfileStore> {
  if (!isDbAvailable()) {
    return { version: AUTH_STORE_VERSION, profiles: {} };
  }

  const encryptionKey = params.encryptionKey ?? resolveCredentialDbEncryptionKey();
  const rows = await loadAuthProfileRows({
    storeKey: params.storeKey,
    encryptionKey,
  });

  const store: AuthProfileStore = {
    version: AUTH_STORE_VERSION,
    profiles: {},
  };

  for (const row of rows) {
    const parsed = parseDbAuthPayload({
      profileKey: row.profile_key,
      dataPlain: row.data_plain,
      cooldownUntil: row.cooldown_until,
    });
    if (!parsed) {
      continue;
    }

    if (parsed.kind === "meta") {
      if (parsed.key === AUTH_META_VERSION_KEY && typeof parsed.value === "number") {
        store.version = parsed.value;
      }
      if (
        parsed.key === AUTH_META_ORDER_KEY &&
        parsed.value &&
        typeof parsed.value === "object" &&
        !Array.isArray(parsed.value)
      ) {
        store.order = parsed.value as Record<string, string[]>;
      }
      if (
        parsed.key === AUTH_META_LAST_GOOD_KEY &&
        parsed.value &&
        typeof parsed.value === "object" &&
        !Array.isArray(parsed.value)
      ) {
        store.lastGood = parsed.value as Record<string, string>;
      }
      continue;
    }

    store.profiles[parsed.profileKey] = parsed.credential;
    if (parsed.usage) {
      store.usageStats = store.usageStats ?? {};
      store.usageStats[parsed.profileKey] = parsed.usage;
    }
  }

  if (params.includeOAuthTokens) {
    if (!encryptionKey) {
      warnMissingEncryptionKey();
    }
    const oauthRows = await loadOAuthTokenRows({ encryptionKey });
    mergeOAuthRowsIntoStore({ rows: oauthRows, store });
  }

  return store;
}

export async function loadAllAuthProfileStoresFromDb(params: {
  mainStoreKey: string;
  encryptionKey?: string;
}): Promise<Map<string, AuthProfileStore>> {
  const stores = new Map<string, AuthProfileStore>();
  if (!isDbAvailable()) {
    return stores;
  }

  const encryptionKey = params.encryptionKey ?? resolveCredentialDbEncryptionKey();
  const keys = new Set<string>([params.mainStoreKey]);

  try {
    const result = await query<{ agent_id: string }>(
      `SELECT DISTINCT agent_id
       FROM auth_profiles`,
    );
    for (const row of result.rows) {
      const key = row.agent_id?.trim();
      if (key) {
        keys.add(key);
      }
    }
  } catch (err) {
    log.warn("failed listing auth profile store keys from DB", {
      err: err instanceof Error ? err.message : String(err),
    });
  }

  for (const key of keys) {
    const includeOAuthTokens = key === params.mainStoreKey;
    const store = await loadAuthProfileStoreFromDb({
      storeKey: key,
      includeOAuthTokens,
      encryptionKey,
    });
    stores.set(key, store);
  }

  return stores;
}

async function persistOAuthTokensForStore(params: {
  store: AuthProfileStore;
  encryptionKey: string;
}): Promise<void> {
  const oauthEntries = Object.entries(params.store.profiles).reduce(
    (acc, [profileId, credential]) => {
      if (credential.type !== "oauth") {
        return acc;
      }
      const oauth = credential;
      const oauthAccountId = typeof oauth.accountId === "string" ? oauth.accountId : undefined;
      const accountId = resolveOAuthAccountId({
        profileId,
        provider: oauth.provider,
        fallbackAccountId: oauthAccountId,
      });
      const expiresAt = toIsoTimestamp(oauth.expires);
      const extraPayload = {
        ...(typeof oauth.enterpriseUrl === "string" ? { enterpriseUrl: oauth.enterpriseUrl } : {}),
        ...(typeof oauth.projectId === "string" ? { projectId: oauth.projectId } : {}),
        ...(typeof oauth.accountId === "string" ? { accountId: oauth.accountId } : {}),
        ...(typeof oauth.clientId === "string" ? { clientId: oauth.clientId } : {}),
        ...(typeof oauth.email === "string" ? { email: oauth.email } : {}),
      };
      acc.push({
        provider: oauth.provider,
        accountId,
        access: oauth.access,
        refresh: oauth.refresh,
        scopes: undefined,
        expiresAt,
        extra: Object.keys(extraPayload).length > 0 ? JSON.stringify(extraPayload) : null,
      });
      return acc;
    },
    [] as Array<{
      provider: string;
      accountId: string;
      access: string;
      refresh: string;
      scopes: string | undefined;
      expiresAt: string | null;
      extra: string | null;
    }>,
  );

  const desired = new Set(oauthEntries.map((entry) => `${entry.provider}\u0000${entry.accountId}`));

  try {
    const existing = await query<{ provider: string; account_id: string }>(
      `SELECT provider, account_id FROM oauth_tokens`,
    );
    for (const row of existing.rows) {
      const key = `${row.provider}\u0000${row.account_id}`;
      if (desired.has(key)) {
        continue;
      }
      await query(
        `DELETE FROM oauth_tokens
         WHERE provider = $1 AND account_id = $2`,
        [row.provider, row.account_id],
      );
    }
  } catch (err) {
    log.warn("failed pruning oauth_tokens rows", {
      err: err instanceof Error ? err.message : String(err),
    });
  }

  for (const entry of oauthEntries) {
    try {
      await query(
        `INSERT INTO oauth_tokens (
           provider,
           account_id,
           access_token,
           refresh_token,
           expires_at,
           scopes,
           extra,
           updated_at
         )
         VALUES (
           $1,
           $2,
           CASE WHEN $3::text IS NULL THEN NULL
             ELSE 'enc:' || encode(pgp_sym_encrypt($3::text, $8::text, 'cipher-algo=aes256,compress-algo=0'), 'base64')
           END,
           CASE WHEN $4::text IS NULL THEN NULL
             ELSE 'enc:' || encode(pgp_sym_encrypt($4::text, $8::text, 'cipher-algo=aes256,compress-algo=0'), 'base64')
           END,
           $5::timestamptz,
           CASE WHEN $6::text IS NULL THEN NULL
             ELSE 'enc:' || encode(pgp_sym_encrypt($6::text, $8::text, 'cipher-algo=aes256,compress-algo=0'), 'base64')
           END,
           CASE WHEN $7::text IS NULL THEN '{}'::jsonb
             ELSE jsonb_build_object(
               'v',
               1,
               'enc',
               encode(pgp_sym_encrypt($7::text, $8::text, 'cipher-algo=aes256,compress-algo=0'), 'base64')
             )
           END,
           now()
         )
         ON CONFLICT (provider, account_id)
         DO UPDATE SET
           access_token = EXCLUDED.access_token,
           refresh_token = EXCLUDED.refresh_token,
           expires_at = EXCLUDED.expires_at,
           scopes = EXCLUDED.scopes,
           extra = EXCLUDED.extra,
           updated_at = now()`,
        [
          entry.provider,
          entry.accountId,
          entry.access,
          entry.refresh,
          entry.expiresAt,
          entry.scopes,
          entry.extra,
          params.encryptionKey,
        ],
      );
    } catch (err) {
      log.warn("failed upserting oauth_tokens row", {
        provider: entry.provider,
        accountId: entry.accountId,
        err: err instanceof Error ? err.message : String(err),
      });
    }
  }
}

export async function persistAuthProfileStoreToDb(params: {
  storeKey: string;
  store: AuthProfileStore;
  encryptionKey?: string;
  syncOAuthTokens?: boolean;
}): Promise<void> {
  if (!isDbAvailable()) {
    return;
  }

  const encryptionKey = params.encryptionKey ?? resolveCredentialDbEncryptionKey();
  if (!encryptionKey) {
    warnMissingEncryptionKey();
    return;
  }

  const rows: Array<{ profileKey: string; payload: string; cooldownUntil: string | null }> = [];

  for (const [profileId, credential] of Object.entries(params.store.profiles)) {
    const usage = params.store.usageStats?.[profileId];
    const payload = JSON.stringify({
      kind: "profile",
      credential: sanitizeCredentialForPersistence(credential),
      usage: sanitizeUsageStatsForPersistence(usage),
    });
    rows.push({
      profileKey: profileId,
      payload,
      cooldownUntil: toIsoTimestamp(usage?.cooldownUntil),
    });
  }

  rows.push({
    profileKey: AUTH_META_VERSION_KEY,
    payload: JSON.stringify({
      kind: "meta",
      key: AUTH_META_VERSION_KEY,
      value: params.store.version ?? AUTH_STORE_VERSION,
    }),
    cooldownUntil: null,
  });

  if (params.store.order) {
    rows.push({
      profileKey: AUTH_META_ORDER_KEY,
      payload: JSON.stringify({
        kind: "meta",
        key: AUTH_META_ORDER_KEY,
        value: params.store.order,
      }),
      cooldownUntil: null,
    });
  }

  if (params.store.lastGood) {
    rows.push({
      profileKey: AUTH_META_LAST_GOOD_KEY,
      payload: JSON.stringify({
        kind: "meta",
        key: AUTH_META_LAST_GOOD_KEY,
        value: params.store.lastGood,
      }),
      cooldownUntil: null,
    });
  }

  const profileKeys = rows.map((row) => row.profileKey);

  try {
    if (profileKeys.length === 0) {
      await query(
        `DELETE FROM auth_profiles
         WHERE agent_id = $1`,
        [params.storeKey],
      );
    } else {
      await query(
        `DELETE FROM auth_profiles
         WHERE agent_id = $1
           AND profile_key <> ALL($2::text[])`,
        [params.storeKey, profileKeys],
      );
    }

    for (const row of rows) {
      await query(
        `INSERT INTO auth_profiles (
           agent_id,
           profile_key,
           data,
           cooldown_until,
           updated_at
         )
         VALUES (
           $1,
           $2,
           jsonb_build_object(
             'v',
             1,
             'enc',
             encode(pgp_sym_encrypt($3::text, $5::text, 'cipher-algo=aes256,compress-algo=0'), 'base64')
           ),
           $4::timestamptz,
           now()
         )
         ON CONFLICT (agent_id, profile_key)
         DO UPDATE SET
           data = EXCLUDED.data,
           cooldown_until = EXCLUDED.cooldown_until,
           updated_at = now()`,
        [params.storeKey, row.profileKey, row.payload, row.cooldownUntil, encryptionKey],
      );
    }
  } catch (err) {
    log.warn("failed persisting auth profile store to DB", {
      storeKey: params.storeKey,
      err: err instanceof Error ? err.message : String(err),
    });
    return;
  }

  if (params.syncOAuthTokens) {
    await persistOAuthTokensForStore({
      store: params.store,
      encryptionKey,
    });
  }
}

export function __resetCredentialDbEncryptionWarningForTest(): void {
  warnedMissingEncryptionKey = false;
}
