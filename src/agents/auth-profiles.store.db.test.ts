import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const dbMock = vi.hoisted(() => {
  type AuthRow = {
    agentId: string;
    profileKey: string;
    dataPlain: string;
    cooldownUntil: string | null;
  };
  type OAuthRow = {
    provider: string;
    accountId: string;
    access: string | null;
    refresh: string | null;
    expiresAt: string | null;
    scopes: string | null;
    extra: string | null;
  };

  const authRows = new Map<string, AuthRow>();
  const oauthRows = new Map<string, OAuthRow>();

  const authKey = (agentId: string, profileKey: string) => `${agentId}\u0000${profileKey}`;
  const oauthKey = (provider: string, accountId: string) => `${provider}\u0000${accountId}`;

  const readParamString = (params: unknown[] | undefined, index: number, fallback = ""): string => {
    const value = params?.[index];
    return typeof value === "string" ? value : fallback;
  };

  const readParamStringArray = (params: unknown[] | undefined, index: number): string[] | null => {
    const value = params?.[index];
    if (!Array.isArray(value)) {
      return null;
    }
    return value.filter((entry): entry is string => typeof entry === "string");
  };

  const reset = () => {
    authRows.clear();
    oauthRows.clear();
  };

  const isDbAvailable = vi.fn(() => true);

  const query = vi.fn(async (sql: string, params?: unknown[]) => {
    const normalized = sql.replace(/\s+/g, " ").trim().toLowerCase();

    if (normalized.startsWith("select distinct agent_id from auth_profiles")) {
      const rows = [...authRows.values()].reduce(
        (acc, row) => {
          if (!acc.some((entry) => entry.agent_id === row.agentId)) {
            acc.push({ agent_id: row.agentId });
          }
          return acc;
        },
        [] as Array<{ agent_id: string }>,
      );
      return { rows };
    }

    if (normalized.includes("from auth_profiles") && normalized.includes("select profile_key")) {
      const agentId = readParamString(params, 0);
      const rows = [...authRows.values()]
        .filter((row) => row.agentId === agentId)
        .toSorted((a, b) => a.profileKey.localeCompare(b.profileKey))
        .map((row) => ({
          profile_key: row.profileKey,
          data_plain: row.dataPlain,
          cooldown_until: row.cooldownUntil,
        }));
      return { rows };
    }

    if (normalized.startsWith("delete from auth_profiles")) {
      const agentId = readParamString(params, 0);
      const keepValues = readParamStringArray(params, 1);
      const keep = keepValues ? new Set(keepValues) : null;
      for (const [key, row] of authRows.entries()) {
        if (row.agentId !== agentId) {
          continue;
        }
        if (keep && keep.has(row.profileKey)) {
          continue;
        }
        authRows.delete(key);
      }
      return { rows: [] };
    }

    if (normalized.startsWith("insert into auth_profiles")) {
      const agentId = readParamString(params, 0);
      const profileKey = readParamString(params, 1);
      const dataPlain = readParamString(params, 2, "{}");
      const cooldownUntil = typeof params?.[3] === "string" ? params?.[3] : null;
      authRows.set(authKey(agentId, profileKey), {
        agentId,
        profileKey,
        dataPlain,
        cooldownUntil,
      });
      return { rows: [] };
    }

    if (normalized.startsWith("select provider, account_id from oauth_tokens")) {
      const rows = [...oauthRows.values()].map((row) => ({
        provider: row.provider,
        account_id: row.accountId,
      }));
      return { rows };
    }

    if (normalized.startsWith("delete from oauth_tokens")) {
      const provider = readParamString(params, 0);
      const accountId = readParamString(params, 1);
      oauthRows.delete(oauthKey(provider, accountId));
      return { rows: [] };
    }

    if (normalized.startsWith("insert into oauth_tokens")) {
      const provider = readParamString(params, 0);
      const accountId = readParamString(params, 1, "default");
      oauthRows.set(oauthKey(provider, accountId), {
        provider,
        accountId,
        access: typeof params?.[2] === "string" ? params?.[2] : null,
        refresh: typeof params?.[3] === "string" ? params?.[3] : null,
        expiresAt: typeof params?.[4] === "string" ? params?.[4] : null,
        scopes: typeof params?.[5] === "string" ? params?.[5] : null,
        extra: typeof params?.[6] === "string" ? params?.[6] : null,
      });
      return { rows: [] };
    }

    if (normalized.includes("from oauth_tokens")) {
      const rows = [...oauthRows.values()].map((row) => ({
        provider: row.provider,
        account_id: row.accountId,
        access_plain: row.access,
        refresh_plain: row.refresh,
        scopes_plain: row.scopes,
        extra_plain: row.extra,
        expires_at: row.expiresAt,
      }));
      return { rows };
    }

    throw new Error(`Unhandled SQL in test mock: ${sql}`);
  });

  return {
    authRows,
    oauthRows,
    isDbAvailable,
    query,
    reset,
  };
});

vi.mock("../infra/db.js", () => ({
  isDbAvailable: dbMock.isDbAvailable,
  query: dbMock.query,
}));

const {
  clearDbAuthProfileStoreSnapshotsForTest,
  clearRuntimeAuthProfileStoreSnapshots,
  ensureAuthProfileStore,
  initAuthProfileStoreFromDb,
  markAuthProfileFailure,
} = await import("./auth-profiles.js");
const { updateAuthProfileStoreWithLock } = await import("./auth-profiles/store.js");

describe("auth profile DB store", () => {
  beforeEach(() => {
    dbMock.reset();
    dbMock.isDbAvailable.mockReturnValue(true);
    dbMock.query.mockClear();
    process.env.DATABASE_URL = "postgresql://railway.internal/openclaw";
    process.env.LLAMACLAW_CREDENTIALS_DB_KEY = "test-db-key";
    clearRuntimeAuthProfileStoreSnapshots();
    clearDbAuthProfileStoreSnapshotsForTest();
  });

  afterEach(() => {
    clearRuntimeAuthProfileStoreSnapshots();
    clearDbAuthProfileStoreSnapshotsForTest();
    delete process.env.DATABASE_URL;
    delete process.env.LLAMACLAW_CREDENTIALS_DB_KEY;
  });

  it("persists cooldown state across restart cache reload", async () => {
    await initAuthProfileStoreFromDb();

    await updateAuthProfileStoreWithLock({
      updater: (store) => {
        store.profiles["openai:default"] = {
          type: "oauth",
          provider: "openai",
          access: "access-one",
          refresh: "refresh-one",
          expires: Date.now() + 60_000,
        };
        return true;
      },
    });

    const store = ensureAuthProfileStore();
    await markAuthProfileFailure({
      store,
      profileId: "openai:default",
      reason: "rate_limit",
    });

    const initialCooldown = store.usageStats?.["openai:default"]?.cooldownUntil;
    expect(typeof initialCooldown).toBe("number");

    clearRuntimeAuthProfileStoreSnapshots();
    clearDbAuthProfileStoreSnapshotsForTest();
    await initAuthProfileStoreFromDb();

    const reloaded = ensureAuthProfileStore();
    expect(reloaded.profiles["openai:default"]).toMatchObject({
      type: "oauth",
      provider: "openai",
      access: "access-one",
      refresh: "refresh-one",
    });
    expect(reloaded.usageStats?.["openai:default"]?.cooldownUntil).toBe(initialCooldown);
    expect(reloaded.usageStats?.["openai:default"]?.errorCount).toBe(1);
  });

  it("hydrates oauth profiles from oauth_tokens when auth_profiles rows are absent", async () => {
    await initAuthProfileStoreFromDb();

    await updateAuthProfileStoreWithLock({
      updater: (store) => {
        store.profiles["openai:default"] = {
          type: "oauth",
          provider: "openai",
          access: "token-from-oauth-table",
          refresh: "refresh-from-oauth-table",
          expires: Date.now() + 120_000,
        };
        return true;
      },
    });

    expect(dbMock.oauthRows.size).toBeGreaterThan(0);
    dbMock.authRows.clear();

    clearRuntimeAuthProfileStoreSnapshots();
    clearDbAuthProfileStoreSnapshotsForTest();
    await initAuthProfileStoreFromDb();

    const reloaded = ensureAuthProfileStore();
    expect(reloaded.profiles["openai:default"]).toMatchObject({
      type: "oauth",
      provider: "openai",
      access: "token-from-oauth-table",
      refresh: "refresh-from-oauth-table",
    });
  });
});
