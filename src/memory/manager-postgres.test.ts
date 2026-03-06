import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OpenClawConfig } from "../config/config.js";
import { getMemorySearchManager } from "./index.js";
import type { MemorySearchManager } from "./types.js";

const testState = vi.hoisted(() => ({
  queryMock: vi.fn(),
  ensureDbSchemaMock: vi.fn(async () => {}),
  providerMode: "with-provider" as "with-provider" | "none",
}));

vi.mock("../infra/db.js", () => ({
  isDbAvailable: () => true,
  query: testState.queryMock,
}));

vi.mock("../infra/db-setup.js", () => ({
  ensureDbSchema: testState.ensureDbSchemaMock,
}));

vi.mock("./embeddings.js", () => ({
  createEmbeddingProvider: async () => {
    if (testState.providerMode === "none") {
      return {
        requestedProvider: "openai",
        provider: null,
        providerUnavailableReason: "missing credentials",
      };
    }
    return {
      requestedProvider: "openai",
      provider: {
        id: "mock",
        model: "mock-embed",
        embedQuery: async () => [0.5, 0.5],
        embedBatch: async (texts: string[]) => texts.map(() => [0.5, 0.5]),
      },
    };
  },
}));

function buildConfig(workspaceDir: string): OpenClawConfig {
  return {
    agents: {
      defaults: {
        workspace: workspaceDir,
        memorySearch: {
          provider: "openai",
          model: "mock-embed",
          store: { path: path.join(workspaceDir, "index.sqlite"), vector: { enabled: true } },
          sync: { watch: false, onSessionStart: false, onSearch: false },
          query: { minScore: 0, hybrid: { enabled: true, vectorWeight: 0.5, textWeight: 0.5 } },
          cache: { enabled: false },
        },
      },
      list: [{ id: "main", default: true }],
    },
  } as OpenClawConfig;
}

function installDefaultQueryMock() {
  testState.queryMock.mockImplementation(async (sql: string) => {
    if (sql.includes("SELECT EXISTS(SELECT 1 FROM pg_type")) {
      return { rows: [{ exists: true }] };
    }
    if (sql.includes("information_schema.tables")) {
      return { rows: [{ exists: true }] };
    }
    if (sql.includes("FROM memory_meta")) {
      return { rows: [] };
    }
    if (sql.includes("SELECT hash") && sql.includes("FROM memory_files")) {
      return { rows: [] };
    }
    if (sql.includes("SELECT path") && sql.includes("FROM memory_files")) {
      return { rows: [] };
    }
    if (sql.includes("count(*)::text AS count") && sql.includes("FROM memory_files")) {
      return { rows: [{ count: "0" }] };
    }
    if (sql.includes("count(*)::text AS count") && sql.includes("FROM chunks_fts")) {
      return { rows: [{ count: "0" }] };
    }
    if (sql.includes("GROUP BY source")) {
      return { rows: [] };
    }
    if (sql.includes("count(*)::text AS count") && sql.includes("FROM embedding_cache")) {
      return { rows: [{ count: "0" }] };
    }
    return { rows: [] };
  });
}

describe("MemoryPostgresIndexManager", () => {
  let workspaceDir = "";
  let manager: MemorySearchManager | null = null;

  beforeEach(async () => {
    workspaceDir = await fs.mkdtemp(path.join(os.tmpdir(), "llamaclaw-pg-memory-"));
    await fs.mkdir(path.join(workspaceDir, "memory"), { recursive: true });
    await fs.writeFile(path.join(workspaceDir, "MEMORY.md"), "alpha memory entry");
    testState.queryMock.mockReset();
    testState.ensureDbSchemaMock.mockClear();
    installDefaultQueryMock();
    testState.providerMode = "with-provider";
  });

  afterEach(async () => {
    if (manager?.close) {
      await manager.close();
    }
    manager = null;
    await fs.rm(workspaceDir, { recursive: true, force: true });
  });

  it("writes memory index rows into PostgreSQL tables during sync", async () => {
    const result = await getMemorySearchManager({
      cfg: buildConfig(workspaceDir),
      agentId: "main",
    });
    expect(result.manager).toBeTruthy();
    if (!result.manager) {
      throw new Error("manager missing");
    }
    manager = result.manager;
    await manager.sync?.({ force: true, reason: "test" });

    const sqlSeen = testState.queryMock.mock.calls
      .map(([sql]) => sql)
      .filter((sql): sql is string => typeof sql === "string");

    expect(sqlSeen.some((sql) => sql.includes("INSERT INTO chunks_fts"))).toBe(true);
    expect(sqlSeen.some((sql) => sql.includes("INSERT INTO chunks_vec"))).toBe(true);
    expect(sqlSeen.some((sql) => sql.includes("INSERT INTO memory_files"))).toBe(true);
    expect(sqlSeen.some((sql) => sql.includes("INSERT INTO memory_meta"))).toBe(true);
  });

  it("uses PostgreSQL tsquery-based keyword search when no embedding provider is available", async () => {
    testState.providerMode = "none";
    testState.queryMock.mockImplementation(async (sql: string) => {
      if (sql.includes("SELECT EXISTS(SELECT 1 FROM pg_type")) {
        return { rows: [{ exists: true }] };
      }
      if (sql.includes("information_schema.tables")) {
        return { rows: [{ exists: true }] };
      }
      if (sql.includes("FROM memory_meta")) {
        return { rows: [] };
      }
      if (sql.includes("FROM chunks_fts") && sql.includes("ts_rank_cd")) {
        return {
          rows: [
            {
              id: "chunk-1",
              path: "memory/2026-01-12.md",
              source: "memory",
              start_line: 1,
              end_line: 1,
              text: "alpha memory entry",
              rank: 0.7,
            },
          ],
        };
      }
      if (sql.includes("count(*)::text AS count")) {
        return { rows: [{ count: "0" }] };
      }
      if (sql.includes("GROUP BY source")) {
        return { rows: [] };
      }
      return { rows: [] };
    });

    const result = await getMemorySearchManager({
      cfg: buildConfig(workspaceDir),
      agentId: "main",
    });
    expect(result.manager).toBeTruthy();
    if (!result.manager) {
      throw new Error("manager missing");
    }
    manager = result.manager;

    const matches = await manager.search("alpha");
    expect(matches.length).toBe(1);
    expect(matches[0]?.path).toBe("memory/2026-01-12.md");

    const sqlSeen = testState.queryMock.mock.calls
      .map(([sql]) => sql)
      .filter((sql): sql is string => typeof sql === "string");
    expect(sqlSeen.some((sql) => sql.includes("websearch_to_tsquery"))).toBe(true);
    expect(sqlSeen.some((sql) => sql.includes("FROM chunks_fts"))).toBe(true);
  });
});
