import fs from "node:fs/promises";
import path from "node:path";
import { resolveAgentDir, resolveAgentWorkspaceDir } from "../agents/agent-scope.js";
import {
  type ResolvedMemorySearchConfig,
  resolveMemorySearchConfig,
} from "../agents/memory-search.js";
import type { OpenClawConfig } from "../config/config.js";
import { createDbTranscriptRef, parseDbTranscriptRef } from "../config/sessions/transcript-ref.js";
import { ensureDbSchema } from "../infra/db-setup.js";
import { isDbAvailable, query } from "../infra/db.js";
import { redactSensitiveText } from "../logging/redact.js";
import { createSubsystemLogger } from "../logging/subsystem.js";
import { onSessionTranscriptUpdate } from "../sessions/transcript-events.js";
import { truncateUtf16Safe } from "../utils.js";
import { enforceEmbeddingMaxInputTokens } from "./embedding-chunk-limits.js";
import {
  createEmbeddingProvider,
  type EmbeddingProvider,
  type EmbeddingProviderResult,
  type GeminiEmbeddingClient,
  type MistralEmbeddingClient,
  type OpenAiEmbeddingClient,
  type VoyageEmbeddingClient,
} from "./embeddings.js";
import { isFileMissingError, statRegularFile } from "./fs-utils.js";
import { mergeHybridResults } from "./hybrid.js";
import {
  buildFileEntry,
  chunkMarkdown,
  cosineSimilarity,
  hashText,
  isMemoryPath,
  listMemoryFiles,
  normalizeExtraMemoryPaths,
  parseEmbedding,
  remapChunkLines,
  runWithConcurrency,
  type MemoryChunk,
  type MemoryFileEntry,
} from "./internal.js";
import { extractKeywords } from "./query-expansion.js";
import {
  buildSessionEntry,
  extractSessionText,
  listSessionFilesForAgent,
} from "./session-files.js";
import type {
  MemoryEmbeddingProbeResult,
  MemoryProviderStatus,
  MemorySearchManager,
  MemorySearchResult,
  MemorySource,
  MemorySyncProgressUpdate,
} from "./types.js";

const SNIPPET_MAX_CHARS = 700;
const SESSION_DIRTY_DEBOUNCE_MS = 2500;
const EMBEDDING_INDEX_CONCURRENCY = 4;
const EMBEDDING_RETRY_MAX_ATTEMPTS = 3;
const EMBEDDING_RETRY_BASE_DELAY_MS = 500;
const EMBEDDING_RETRY_MAX_DELAY_MS = 8000;
const EMBEDDING_QUERY_TIMEOUT_REMOTE_MS = 60_000;
const EMBEDDING_QUERY_TIMEOUT_LOCAL_MS = 5 * 60 * 1000;
const EMBEDDING_BATCH_TIMEOUT_REMOTE_MS = 2 * 60_000;
const EMBEDDING_BATCH_TIMEOUT_LOCAL_MS = 10 * 60_000;

type MemoryIndexMeta = {
  model: string;
  provider: string;
  providerKey?: string;
  sources?: MemorySource[];
  chunkTokens: number;
  chunkOverlap: number;
  vectorDims?: number;
};

type PgMemoryIndexEntry = {
  path: string;
  absPath: string;
  mtimeMs: number;
  size: number;
  hash: string;
  content?: string;
  lineMap?: number[];
};

type SourceCount = {
  source: MemorySource;
  files: number;
  chunks: number;
};

type CachedStatusCounts = {
  files: number;
  chunks: number;
  sourceCounts: SourceCount[];
  cacheEntries: number;
};

const PG_INDEX_CACHE = new Map<string, MemoryPostgresIndexManager>();
const PG_INDEX_CACHE_PENDING = new Map<string, Promise<MemoryPostgresIndexManager>>();

const log = createSubsystemLogger("memory");

function normalizeMemorySources(input: unknown): MemorySource[] {
  if (!Array.isArray(input)) {
    return ["memory"];
  }
  const unique = new Set<MemorySource>();
  for (const source of input) {
    if (source === "memory" || source === "sessions") {
      unique.add(source);
    }
  }
  const normalized = Array.from(unique).toSorted();
  return normalized.length > 0 ? normalized : ["memory"];
}

function clampLimit(value: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(1, Math.floor(value));
}

function parseFiniteNumber(value: unknown, fallback = 0): number {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : fallback;
  }
  if (typeof value === "string") {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

function parseEmbeddingJson(value: unknown): number[] {
  if (Array.isArray(value)) {
    return value
      .map((entry) => (typeof entry === "number" ? entry : Number.NaN))
      .filter((entry) => Number.isFinite(entry));
  }
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) {
        return parsed
          .map((entry) => (typeof entry === "number" ? entry : Number.NaN))
          .filter((entry) => Number.isFinite(entry));
      }
    } catch {
      return [];
    }
  }
  return [];
}

function normalizeSessionTextForIndex(value: string): string {
  return value
    .replace(/\s*\n+\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function scoreFromTsRank(rank: number): number {
  const clamped = Math.max(0, rank);
  return clamped / (1 + clamped);
}

function toPgVectorLiteral(embedding: number[]): string {
  const compact = embedding.map((value) => Number.parseFloat(value.toFixed(8)));
  return `[${compact.join(",")}]`;
}

export class MemoryPostgresIndexManager implements MemorySearchManager {
  private readonly cacheKey: string;
  private readonly cfg: OpenClawConfig;
  private readonly agentId: string;
  private readonly workspaceDir: string;
  private readonly settings: ResolvedMemorySearchConfig;
  private readonly requestedProvider: "openai" | "local" | "gemini" | "voyage" | "mistral" | "auto";
  private readonly providerUnavailableReason?: string;
  private provider: EmbeddingProvider | null;
  private fallbackFrom?: "openai" | "local" | "gemini" | "voyage" | "mistral";
  private fallbackReason?: string;
  private openAi?: OpenAiEmbeddingClient;
  private gemini?: GeminiEmbeddingClient;
  private voyage?: VoyageEmbeddingClient;
  private mistral?: MistralEmbeddingClient;
  private readonly sources: Set<MemorySource>;
  private providerKey: string;
  private readonly cache: { enabled: boolean; maxEntries?: number };
  private readonly vector: {
    enabled: boolean;
    available: boolean | null;
    loadError?: string;
    dims?: number;
  };
  private readonly fts: {
    enabled: boolean;
    available: boolean;
    loadError?: string;
  };
  private sessionWatchTimer: NodeJS.Timeout | null = null;
  private sessionUnsubscribe: (() => void) | null = null;
  private intervalTimer: NodeJS.Timeout | null = null;
  private closed = false;
  private dirty = false;
  private sessionsDirty = false;
  private sessionsDirtyRefs = new Set<string>();
  private syncPromise: Promise<void> | null = null;
  private readonlyRecoveryAttempts = 0;
  private readonlyRecoverySuccesses = 0;
  private readonlyRecoveryFailures = 0;
  private readonlyRecoveryLastError?: string;
  private statusCounts: CachedStatusCounts = {
    files: 0,
    chunks: 0,
    sourceCounts: [],
    cacheEntries: 0,
  };

  static async get(params: {
    cfg: OpenClawConfig;
    agentId: string;
    purpose?: "default" | "status";
  }): Promise<MemoryPostgresIndexManager | null> {
    if (!isDbAvailable()) {
      return null;
    }
    const settings = resolveMemorySearchConfig(params.cfg, params.agentId);
    if (!settings) {
      return null;
    }
    const workspaceDir = resolveAgentWorkspaceDir(params.cfg, params.agentId);
    const key = `${params.agentId}:${workspaceDir}:pg:${JSON.stringify(settings)}`;
    const existing = PG_INDEX_CACHE.get(key);
    if (existing) {
      return existing;
    }
    const pending = PG_INDEX_CACHE_PENDING.get(key);
    if (pending) {
      return pending;
    }
    const createPromise = (async () => {
      const providerResult = await createEmbeddingProvider({
        config: params.cfg,
        agentDir: resolveAgentDir(params.cfg, params.agentId),
        provider: settings.provider,
        remote: settings.remote,
        model: settings.model,
        fallback: settings.fallback,
        local: settings.local,
      });
      const refreshed = PG_INDEX_CACHE.get(key);
      if (refreshed) {
        return refreshed;
      }
      const manager = new MemoryPostgresIndexManager({
        cacheKey: key,
        cfg: params.cfg,
        agentId: params.agentId,
        workspaceDir,
        settings,
        providerResult,
      });
      await manager.initialize(params.purpose);
      PG_INDEX_CACHE.set(key, manager);
      return manager;
    })();
    PG_INDEX_CACHE_PENDING.set(key, createPromise);
    try {
      return await createPromise;
    } finally {
      if (PG_INDEX_CACHE_PENDING.get(key) === createPromise) {
        PG_INDEX_CACHE_PENDING.delete(key);
      }
    }
  }

  private constructor(params: {
    cacheKey: string;
    cfg: OpenClawConfig;
    agentId: string;
    workspaceDir: string;
    settings: ResolvedMemorySearchConfig;
    providerResult: EmbeddingProviderResult;
  }) {
    this.cacheKey = params.cacheKey;
    this.cfg = params.cfg;
    this.agentId = params.agentId;
    this.workspaceDir = params.workspaceDir;
    this.settings = params.settings;
    this.provider = params.providerResult.provider;
    this.requestedProvider = params.providerResult.requestedProvider;
    this.fallbackFrom = params.providerResult.fallbackFrom;
    this.fallbackReason = params.providerResult.fallbackReason;
    this.providerUnavailableReason = params.providerResult.providerUnavailableReason;
    this.openAi = params.providerResult.openAi;
    this.gemini = params.providerResult.gemini;
    this.voyage = params.providerResult.voyage;
    this.mistral = params.providerResult.mistral;
    this.sources = new Set(params.settings.sources);
    this.providerKey = this.computeProviderKey();
    this.cache = {
      enabled: params.settings.cache.enabled,
      maxEntries: params.settings.cache.maxEntries,
    };
    this.vector = {
      enabled: params.settings.store.vector.enabled,
      available: null,
    };
    this.fts = {
      enabled: params.settings.query.hybrid.enabled || !this.provider,
      available: true,
    };
  }

  private async initialize(purpose: "default" | "status" | undefined): Promise<void> {
    await ensureDbSchema();
    await this.refreshVectorAvailability();
    const meta = await this.readMeta();
    if (meta?.vectorDims) {
      this.vector.dims = meta.vectorDims;
    }
    this.ensureSessionListener();
    this.ensureIntervalSync();
    const statusOnly = purpose === "status";
    this.dirty = this.sources.has("memory") && (statusOnly ? !meta : true);
    await this.refreshStatusCounts();
  }

  async warmSession(sessionKey?: string): Promise<void> {
    if (!this.settings.sync.onSessionStart) {
      return;
    }
    if (sessionKey?.trim()) {
      this.sessionsDirty = true;
    }
    void this.sync({ reason: "session-start" }).catch((err) => {
      log.warn(`memory sync failed (session-start): ${String(err)}`);
    });
  }

  async search(
    queryText: string,
    opts?: { maxResults?: number; minScore?: number; sessionKey?: string },
  ): Promise<MemorySearchResult[]> {
    void this.warmSession(opts?.sessionKey);
    if (this.settings.sync.onSearch && (this.dirty || this.sessionsDirty)) {
      void this.sync({ reason: "search" }).catch((err) => {
        log.warn(`memory sync failed (search): ${String(err)}`);
      });
    }
    const cleaned = queryText.trim();
    if (!cleaned) {
      return [];
    }
    const minScore = opts?.minScore ?? this.settings.query.minScore;
    const maxResults = clampLimit(opts?.maxResults ?? this.settings.query.maxResults, 6);
    const hybrid = this.settings.query.hybrid;
    const candidates = Math.min(
      200,
      Math.max(1, Math.floor(maxResults * hybrid.candidateMultiplier)),
    );

    if (!this.provider) {
      if (!this.fts.enabled || !this.fts.available) {
        log.warn("memory search: no provider and FTS unavailable");
        return [];
      }
      const keywords = extractKeywords(cleaned);
      const terms = keywords.length > 0 ? keywords : [cleaned];
      const resultSets = await Promise.all(
        terms.map(async (term) => await this.searchKeyword(term, candidates).catch(() => [])),
      );
      const deduped = new Map<string, (typeof resultSets)[0][number]>();
      for (const set of resultSets) {
        for (const row of set) {
          const existing = deduped.get(row.id);
          if (!existing || row.score > existing.score) {
            deduped.set(row.id, row);
          }
        }
      }
      return Array.from(deduped.values())
        .toSorted((a, b) => b.score - a.score)
        .filter((entry) => entry.score >= minScore)
        .slice(0, maxResults)
        .map((entry) => ({
          path: entry.path,
          startLine: entry.startLine,
          endLine: entry.endLine,
          score: entry.score,
          snippet: entry.snippet,
          source: entry.source,
        }));
    }

    const keywordResults = hybrid.enabled ? await this.searchKeyword(cleaned, candidates) : [];
    const queryVec = await this.embedQueryWithTimeout(cleaned);
    const hasVector = queryVec.some((value) => value !== 0);
    const vectorResults = hasVector ? await this.searchVector(queryVec, candidates) : [];

    if (!hybrid.enabled) {
      return vectorResults
        .filter((entry) => entry.score >= minScore)
        .slice(0, maxResults)
        .map((entry) => ({
          path: entry.path,
          startLine: entry.startLine,
          endLine: entry.endLine,
          score: entry.score,
          snippet: entry.snippet,
          source: entry.source,
        }));
    }

    const merged = await mergeHybridResults({
      vector: vectorResults.map((entry) => ({
        id: entry.id,
        path: entry.path,
        startLine: entry.startLine,
        endLine: entry.endLine,
        source: entry.source,
        snippet: entry.snippet,
        vectorScore: entry.score,
      })),
      keyword: keywordResults.map((entry) => ({
        id: entry.id,
        path: entry.path,
        startLine: entry.startLine,
        endLine: entry.endLine,
        source: entry.source,
        snippet: entry.snippet,
        textScore: entry.textScore,
      })),
      vectorWeight: hybrid.vectorWeight,
      textWeight: hybrid.textWeight,
      mmr: hybrid.mmr,
      temporalDecay: hybrid.temporalDecay,
      workspaceDir: this.workspaceDir,
    });
    const strict = merged.filter((entry) => entry.score >= minScore);
    if (strict.length > 0 || keywordResults.length === 0) {
      return strict.slice(0, maxResults).map((entry) => ({
        ...entry,
        source: entry.source as MemorySource,
      }));
    }
    const relaxedMinScore = Math.min(minScore, hybrid.textWeight);
    const keywordKeys = new Set(
      keywordResults.map(
        (entry) => `${entry.source}:${entry.path}:${entry.startLine}:${entry.endLine}`,
      ),
    );
    return merged
      .filter(
        (entry) =>
          keywordKeys.has(`${entry.source}:${entry.path}:${entry.startLine}:${entry.endLine}`) &&
          entry.score >= relaxedMinScore,
      )
      .slice(0, maxResults)
      .map((entry) => ({
        ...entry,
        source: entry.source as MemorySource,
      }));
  }

  private async searchKeyword(
    queryText: string,
    limit: number,
  ): Promise<Array<MemorySearchResult & { id: string; textScore: number }>> {
    if (!this.fts.enabled || !this.fts.available) {
      return [];
    }
    if (limit <= 0) {
      return [];
    }
    const sources = this.resolveConfiguredSourcesForMeta();
    const providerModel = this.provider?.model;
    const rows = await this.runKeywordQueryWithFallback({
      queryText,
      limit,
      providerModel,
      sources,
    });
    return rows.map((row) => {
      const rank = parseFiniteNumber(row.rank, 0);
      const textScore = scoreFromTsRank(rank);
      return {
        id: row.id,
        path: row.path,
        startLine: row.start_line,
        endLine: row.end_line,
        score: textScore,
        textScore,
        snippet: truncateUtf16Safe(row.text, SNIPPET_MAX_CHARS),
        source: row.source as MemorySource,
      };
    });
  }

  private async runKeywordQueryWithFallback(params: {
    queryText: string;
    limit: number;
    providerModel?: string;
    sources: MemorySource[];
  }): Promise<
    Array<{
      id: string;
      path: string;
      source: string;
      start_line: number;
      end_line: number;
      text: string;
      rank: number;
    }>
  > {
    try {
      return await this.runKeywordQuery({
        tsFunction: "websearch_to_tsquery",
        queryText: params.queryText,
        limit: params.limit,
        providerModel: params.providerModel,
        sources: params.sources,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.fts.loadError = message;
      return await this.runKeywordQuery({
        tsFunction: "plainto_tsquery",
        queryText: params.queryText,
        limit: params.limit,
        providerModel: params.providerModel,
        sources: params.sources,
      });
    }
  }

  private async runKeywordQuery(params: {
    tsFunction: "websearch_to_tsquery" | "plainto_tsquery";
    queryText: string;
    limit: number;
    providerModel?: string;
    sources: MemorySource[];
  }): Promise<
    Array<{
      id: string;
      path: string;
      source: string;
      start_line: number;
      end_line: number;
      text: string;
      rank: number;
    }>
  > {
    const values: unknown[] = [this.agentId, params.queryText];
    const conditions = [`agent_id = $1`, `document @@ ${params.tsFunction}('simple', $2)`];
    if (params.providerModel) {
      values.push(params.providerModel);
      conditions.push(`model = $${values.length}`);
    }
    if (params.sources.length > 0) {
      values.push(params.sources);
      conditions.push(`source = ANY($${values.length}::text[])`);
    }
    values.push(params.limit);
    const limitParam = `$${values.length}`;
    const sql =
      `SELECT id, path, source, start_line, end_line, text,\n` +
      `       ts_rank_cd(document, ${params.tsFunction}('simple', $2)) AS rank\n` +
      `  FROM chunks_fts\n` +
      ` WHERE ${conditions.join(" AND ")}\n` +
      ` ORDER BY rank DESC, id ASC\n` +
      ` LIMIT ${limitParam}`;
    const result = await query<{
      id: string;
      path: string;
      source: string;
      start_line: number;
      end_line: number;
      text: string;
      rank: number;
    }>(sql, values);
    return result.rows;
  }

  private async searchVector(
    queryVec: number[],
    limit: number,
  ): Promise<Array<MemorySearchResult & { id: string }>> {
    if (!this.provider || queryVec.length === 0 || limit <= 0) {
      return [];
    }
    if (this.vector.available !== false) {
      try {
        return await this.searchVectorWithPgvector(queryVec, limit);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        this.vector.available = false;
        this.vector.loadError = message;
        log.warn(`pgvector search unavailable; falling back to JSON vectors: ${message}`);
      }
    }
    return await this.searchVectorWithJsonFallback(queryVec, limit);
  }

  private async searchVectorWithPgvector(
    queryVec: number[],
    limit: number,
  ): Promise<Array<MemorySearchResult & { id: string }>> {
    const vectorLiteral = toPgVectorLiteral(queryVec);
    const values: unknown[] = [vectorLiteral, this.agentId, this.provider?.model ?? ""];
    const conditions = [`agent_id = $2`, `model = $3`, `embedding IS NOT NULL`];
    const sources = this.resolveConfiguredSourcesForMeta();
    if (sources.length > 0) {
      values.push(sources);
      conditions.push(`source = ANY($${values.length}::text[])`);
    }
    values.push(limit);
    const limitParam = `$${values.length}`;
    const sql =
      `SELECT id, path, source, start_line, end_line, text,\n` +
      `       (1 - (embedding <=> $1::vector)) AS score\n` +
      `  FROM chunks_vec\n` +
      ` WHERE ${conditions.join(" AND ")}\n` +
      ` ORDER BY embedding <=> $1::vector ASC\n` +
      ` LIMIT ${limitParam}`;
    const result = await query<{
      id: string;
      path: string;
      source: string;
      start_line: number;
      end_line: number;
      text: string;
      score: number;
    }>(sql, values);
    this.vector.available = true;
    return result.rows.map((row) => ({
      id: row.id,
      path: row.path,
      startLine: row.start_line,
      endLine: row.end_line,
      score: parseFiniteNumber(row.score, 0),
      snippet: truncateUtf16Safe(row.text, SNIPPET_MAX_CHARS),
      source: row.source as MemorySource,
    }));
  }

  private async searchVectorWithJsonFallback(
    queryVec: number[],
    limit: number,
  ): Promise<Array<MemorySearchResult & { id: string }>> {
    const values: unknown[] = [this.agentId, this.provider?.model ?? ""];
    const conditions = [`agent_id = $1`, `model = $2`];
    const sources = this.resolveConfiguredSourcesForMeta();
    if (sources.length > 0) {
      values.push(sources);
      conditions.push(`source = ANY($${values.length}::text[])`);
    }
    values.push(Math.max(limit * 4, limit));
    const limitParam = `$${values.length}`;
    const sql =
      `SELECT id, path, source, start_line, end_line, text, embedding_json\n` +
      `  FROM chunks_vec\n` +
      ` WHERE ${conditions.join(" AND ")}\n` +
      ` LIMIT ${limitParam}`;
    let result;
    try {
      result = await query<{
        id: string;
        path: string;
        source: string;
        start_line: number;
        end_line: number;
        text: string;
        embedding_json: unknown;
      }>(sql, values);
    } catch {
      return [];
    }
    return result.rows
      .map((row) => {
        const embedding = parseEmbeddingJson(row.embedding_json);
        if (embedding.length === 0) {
          return null;
        }
        return {
          id: row.id,
          path: row.path,
          startLine: row.start_line,
          endLine: row.end_line,
          score: cosineSimilarity(queryVec, embedding),
          snippet: truncateUtf16Safe(row.text, SNIPPET_MAX_CHARS),
          source: row.source as MemorySource,
        };
      })
      .filter((entry): entry is MemorySearchResult & { id: string } => Boolean(entry))
      .toSorted((a, b) => b.score - a.score)
      .slice(0, limit);
  }

  async sync(params?: {
    reason?: string;
    force?: boolean;
    progress?: (update: MemorySyncProgressUpdate) => void;
  }): Promise<void> {
    if (this.closed) {
      return;
    }
    if (this.syncPromise) {
      return await this.syncPromise;
    }
    this.syncPromise = this.runSync(params).finally(() => {
      this.syncPromise = null;
    });
    return await this.syncPromise;
  }

  private shouldSyncSessions(
    params?: { reason?: string; force?: boolean },
    needsFullReindex = false,
  ) {
    if (!this.sources.has("sessions")) {
      return false;
    }
    if (params?.force || needsFullReindex) {
      return true;
    }
    const reason = params?.reason;
    if (reason === "session-start") {
      return false;
    }
    return this.sessionsDirty && this.sessionsDirtyRefs.size > 0;
  }

  private async runSync(params?: {
    reason?: string;
    force?: boolean;
    progress?: (update: MemorySyncProgressUpdate) => void;
  }): Promise<void> {
    if (params?.progress) {
      params.progress({
        completed: 0,
        total: 0,
        label: "Preparing PostgreSQL memory sync…",
      });
    }

    const meta = await this.readMeta();
    const configuredSources = this.resolveConfiguredSourcesForMeta();
    const nextProviderModel = this.provider?.model ?? "fts-only";
    const nextProviderId = this.provider?.id ?? "none";
    const needsFullReindex =
      Boolean(params?.force) ||
      !meta ||
      meta.model !== nextProviderModel ||
      meta.provider !== nextProviderId ||
      meta.providerKey !== this.providerKey ||
      meta.chunkTokens !== this.settings.chunking.tokens ||
      meta.chunkOverlap !== this.settings.chunking.overlap ||
      this.metaSourcesDiffer(meta, configuredSources);

    try {
      if (needsFullReindex) {
        await this.resetIndex();
      }

      const shouldSyncMemory =
        this.sources.has("memory") && (Boolean(params?.force) || needsFullReindex || this.dirty);
      const shouldSyncSessions = this.shouldSyncSessions(params, needsFullReindex);

      if (shouldSyncMemory) {
        await this.syncMemoryFiles({ needsFullReindex, progress: params?.progress });
        this.dirty = false;
      }

      if (shouldSyncSessions) {
        await this.syncSessionFiles({ needsFullReindex, progress: params?.progress });
        this.sessionsDirty = false;
        this.sessionsDirtyRefs.clear();
      } else if (this.sessionsDirtyRefs.size > 0) {
        this.sessionsDirty = true;
      } else {
        this.sessionsDirty = false;
      }
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      const activated =
        this.shouldFallbackOnError(reason) && (await this.activateFallbackProvider(reason));
      if (activated) {
        await this.runSync({
          reason: params?.reason ?? "fallback",
          force: true,
          progress: params?.progress,
        });
        return;
      }
      throw err;
    }

    const nextMeta: MemoryIndexMeta = {
      model: nextProviderModel,
      provider: nextProviderId,
      providerKey: this.providerKey,
      sources: configuredSources,
      chunkTokens: this.settings.chunking.tokens,
      chunkOverlap: this.settings.chunking.overlap,
      vectorDims: this.vector.dims,
    };
    await this.writeMeta(nextMeta);
    await this.pruneEmbeddingCacheIfNeeded();
    await this.refreshStatusCounts();
  }

  private shouldFallbackOnError(message: string): boolean {
    return /embedding|embeddings|batch/i.test(message);
  }

  private async activateFallbackProvider(reason: string): Promise<boolean> {
    const fallback = this.settings.fallback;
    if (!fallback || fallback === "none" || !this.provider || fallback === this.provider.id) {
      return false;
    }
    if (this.fallbackFrom) {
      return false;
    }
    const fallbackFrom = this.provider.id as "openai" | "gemini" | "local" | "voyage" | "mistral";
    const fallbackResult = await createEmbeddingProvider({
      config: this.cfg,
      agentDir: resolveAgentDir(this.cfg, this.agentId),
      provider: fallback,
      remote: this.settings.remote,
      model: this.settings.model,
      fallback: "none",
      local: this.settings.local,
    });

    this.fallbackFrom = fallbackFrom;
    this.fallbackReason = reason;
    this.provider = fallbackResult.provider;
    this.openAi = fallbackResult.openAi;
    this.gemini = fallbackResult.gemini;
    this.voyage = fallbackResult.voyage;
    this.mistral = fallbackResult.mistral;
    this.providerKey = this.computeProviderKey();
    log.warn(`memory embeddings: switched to fallback provider (${fallback})`, { reason });
    return true;
  }

  private async resetIndex(): Promise<void> {
    await query(`DELETE FROM memory_files WHERE agent_id = $1`, [this.agentId]);
    await query(`DELETE FROM chunks_fts WHERE agent_id = $1`, [this.agentId]);
    try {
      await query(`DELETE FROM chunks_vec WHERE agent_id = $1`, [this.agentId]);
    } catch {
      // chunks_vec may not exist when pgvector extension is unavailable.
    }
    this.sessionsDirtyRefs.clear();
    this.vector.dims = undefined;
  }

  private async syncMemoryFiles(params: {
    needsFullReindex: boolean;
    progress?: (update: MemorySyncProgressUpdate) => void;
  }): Promise<void> {
    const files = await listMemoryFiles(this.workspaceDir, this.settings.extraPaths);
    const fileEntries = (
      await Promise.all(
        files.map(async (filePath) => await buildFileEntry(filePath, this.workspaceDir)),
      )
    ).filter((entry): entry is MemoryFileEntry => entry !== null);

    const total = fileEntries.length;
    let completed = 0;
    if (params.progress) {
      params.progress({
        completed,
        total,
        label: "Indexing memory files (PostgreSQL)…",
      });
    }

    const activePaths = new Set(fileEntries.map((entry) => entry.path));
    const tasks = fileEntries.map((entry) => async () => {
      const existingHash = await this.readStoredFileHash(entry.path, "memory");
      if (!params.needsFullReindex && existingHash === entry.hash) {
        completed += 1;
        params.progress?.({ completed, total });
        return;
      }
      await this.indexEntry(entry, { source: "memory" });
      completed += 1;
      params.progress?.({ completed, total });
    });
    await runWithConcurrency(tasks, EMBEDDING_INDEX_CONCURRENCY);

    const staleResult = await query<{ path: string }>(
      `SELECT path FROM memory_files WHERE agent_id = $1 AND source = $2`,
      [this.agentId, "memory"],
    );
    for (const stale of staleResult.rows) {
      if (activePaths.has(stale.path)) {
        continue;
      }
      await this.deleteIndexedPath(stale.path, "memory");
    }
  }

  private async syncSessionFiles(params: {
    needsFullReindex: boolean;
    progress?: (update: MemorySyncProgressUpdate) => void;
  }): Promise<void> {
    const files = await listSessionFilesForAgent(this.agentId);
    const indexAll = params.needsFullReindex || this.sessionsDirtyRefs.size === 0;
    const total = files.length;
    let completed = 0;
    if (params.progress) {
      params.progress({
        completed,
        total,
        label: "Indexing session files (PostgreSQL)…",
      });
    }

    const activePaths = new Set<string>();
    const tasks = files.map((sessionRef) => async () => {
      const entry = await this.buildSessionEntryForRailway(sessionRef);
      if (!entry) {
        completed += 1;
        params.progress?.({ completed, total });
        return;
      }
      activePaths.add(entry.path);
      if (!indexAll && !this.sessionsDirtyRefs.has(sessionRef)) {
        completed += 1;
        params.progress?.({ completed, total });
        return;
      }
      const existingHash = await this.readStoredFileHash(entry.path, "sessions");
      if (!params.needsFullReindex && existingHash === entry.hash) {
        completed += 1;
        params.progress?.({ completed, total });
        return;
      }
      await this.indexEntry(entry, { source: "sessions", content: entry.content });
      completed += 1;
      params.progress?.({ completed, total });
    });
    await runWithConcurrency(tasks, EMBEDDING_INDEX_CONCURRENCY);

    const staleResult = await query<{ path: string }>(
      `SELECT path FROM memory_files WHERE agent_id = $1 AND source = $2`,
      [this.agentId, "sessions"],
    );
    for (const stale of staleResult.rows) {
      if (activePaths.has(stale.path)) {
        continue;
      }
      await this.deleteIndexedPath(stale.path, "sessions");
    }
  }

  private async buildSessionEntryForRailway(
    sessionRef: string,
  ): Promise<PgMemoryIndexEntry | null> {
    const parsed = parseDbTranscriptRef(sessionRef);
    if (parsed) {
      return await this.buildSessionEntryFromDb(parsed.sessionId);
    }
    const entry = await buildSessionEntry(sessionRef);
    if (!entry) {
      return null;
    }
    return {
      path: entry.path,
      absPath: entry.absPath,
      mtimeMs: entry.mtimeMs,
      size: entry.size,
      hash: entry.hash,
      content: entry.content,
      lineMap: entry.lineMap,
    };
  }

  private async buildSessionEntryFromDb(sessionId: string): Promise<PgMemoryIndexEntry | null> {
    const storePathPattern = `%/agents/${this.agentId}/%`;
    const rows = await query<{
      id: number;
      role: string;
      content: unknown;
      created_at: string;
    }>(
      `SELECT id, role, content, created_at
         FROM messages
        WHERE session_id = $1
          AND store_path LIKE $2
        ORDER BY created_at ASC, id ASC`,
      [sessionId, storePathPattern],
    );
    if (rows.rows.length === 0) {
      return null;
    }

    const collected: string[] = [];
    const lineMap: number[] = [];
    for (let idx = 0; idx < rows.rows.length; idx += 1) {
      const row = rows.rows[idx];
      if (row.role !== "user" && row.role !== "assistant") {
        continue;
      }
      const text = extractSessionText(row.content);
      if (!text) {
        continue;
      }
      const normalized = normalizeSessionTextForIndex(text);
      if (!normalized) {
        continue;
      }
      const safe = redactSensitiveText(normalized, { mode: "tools" });
      const label = row.role === "user" ? "User" : "Assistant";
      collected.push(`${label}: ${safe}`);
      lineMap.push(idx + 1);
    }

    const content = collected.join("\n");
    const latest = rows.rows[rows.rows.length - 1];
    const parsedMtime = latest?.created_at ? Date.parse(latest.created_at) : Date.now();
    const mtimeMs = Number.isFinite(parsedMtime) ? parsedMtime : Date.now();
    return {
      path: path.join("sessions", `${sessionId}.jsonl`).replace(/\\/g, "/"),
      absPath: createDbTranscriptRef(sessionId),
      mtimeMs,
      size: Buffer.byteLength(content, "utf8"),
      hash: hashText(`${content}\n${lineMap.join(",")}`),
      content,
      lineMap,
    };
  }

  private async indexEntry(
    entry: PgMemoryIndexEntry,
    options: { source: MemorySource; content?: string },
  ): Promise<void> {
    const content = options.content ?? (await fs.readFile(entry.absPath, "utf-8"));
    let chunks = chunkMarkdown(content, this.settings.chunking).filter(
      (chunk) => chunk.text.trim().length > 0,
    );
    if (options.source === "sessions" && entry.lineMap && entry.lineMap.length > 0) {
      remapChunkLines(chunks, entry.lineMap);
    }
    if (this.provider) {
      chunks = enforceEmbeddingMaxInputTokens(
        this.provider,
        chunks,
        Math.max(1, this.settings.chunking.tokens * 4),
      );
    }

    const embeddings = this.provider ? await this.embedChunks(chunks) : chunks.map(() => []);
    const sample = embeddings.find((embedding) => embedding.length > 0);
    if (sample && sample.length > 0) {
      this.vector.dims = sample.length;
    }
    const modelTag = this.provider?.model ?? "fts-only";

    await query(
      `DELETE FROM chunks_fts
        WHERE agent_id = $1
          AND path = $2
          AND source = $3
          AND model = $4`,
      [this.agentId, entry.path, options.source, modelTag],
    );
    try {
      await query(
        `DELETE FROM chunks_vec
          WHERE agent_id = $1
            AND path = $2
            AND source = $3
            AND model = $4`,
        [this.agentId, entry.path, options.source, modelTag],
      );
    } catch {
      // chunks_vec may not exist without pgvector.
    }

    for (let index = 0; index < chunks.length; index += 1) {
      const chunk = chunks[index];
      if (!chunk) {
        continue;
      }
      const embedding = embeddings[index] ?? [];
      const id = hashText(
        `${options.source}:${entry.path}:${chunk.startLine}:${chunk.endLine}:${chunk.hash}:${modelTag}`,
      );
      await query(
        `INSERT INTO chunks_fts (
           id, agent_id, source, path, model, start_line, end_line, text, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
         ON CONFLICT(id) DO UPDATE SET
           source = excluded.source,
           path = excluded.path,
           model = excluded.model,
           start_line = excluded.start_line,
           end_line = excluded.end_line,
           text = excluded.text,
           updated_at = excluded.updated_at`,
        [
          id,
          this.agentId,
          options.source,
          entry.path,
          modelTag,
          chunk.startLine,
          chunk.endLine,
          chunk.text,
        ],
      );
      if (embedding.length > 0) {
        await this.upsertVectorChunk({
          id,
          source: options.source,
          path: entry.path,
          chunk,
          hash: chunk.hash,
          model: modelTag,
          embedding,
        });
      }
    }

    await query(
      `INSERT INTO memory_files (
         agent_id, path, source, hash, mtime_ms, size_bytes, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, now())
       ON CONFLICT(agent_id, path, source) DO UPDATE SET
         hash = excluded.hash,
         mtime_ms = excluded.mtime_ms,
         size_bytes = excluded.size_bytes,
         updated_at = excluded.updated_at`,
      [this.agentId, entry.path, options.source, entry.hash, Math.floor(entry.mtimeMs), entry.size],
    );
  }

  private async upsertVectorChunk(params: {
    id: string;
    source: MemorySource;
    path: string;
    chunk: MemoryChunk;
    hash: string;
    model: string;
    embedding: number[];
  }): Promise<void> {
    const embeddingJson = JSON.stringify(params.embedding);
    const metadata = JSON.stringify({
      startLine: params.chunk.startLine,
      endLine: params.chunk.endLine,
      source: params.source,
    });
    const vectorLiteral = toPgVectorLiteral(params.embedding);
    try {
      await query(
        `INSERT INTO chunks_vec (
           id, agent_id, source, path, start_line, end_line, hash, model, text, embedding, embedding_json, metadata, updated_at
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7, $8, $9, $10::vector, $11::jsonb, $12::jsonb, now()
         )
         ON CONFLICT(id) DO UPDATE SET
           source = excluded.source,
           path = excluded.path,
           start_line = excluded.start_line,
           end_line = excluded.end_line,
           hash = excluded.hash,
           model = excluded.model,
           text = excluded.text,
           embedding = excluded.embedding,
           embedding_json = excluded.embedding_json,
           metadata = excluded.metadata,
           updated_at = excluded.updated_at`,
        [
          params.id,
          this.agentId,
          params.source,
          params.path,
          params.chunk.startLine,
          params.chunk.endLine,
          params.hash,
          params.model,
          params.chunk.text,
          vectorLiteral,
          embeddingJson,
          metadata,
        ],
      );
      this.vector.available = true;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.vector.available = false;
      this.vector.loadError = message;
      try {
        await query(
          `INSERT INTO chunks_vec (
             id, agent_id, source, path, start_line, end_line, hash, model, text, embedding_json, metadata, updated_at
           ) VALUES (
             $1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::jsonb, now()
           )
           ON CONFLICT(id) DO UPDATE SET
             source = excluded.source,
             path = excluded.path,
             start_line = excluded.start_line,
             end_line = excluded.end_line,
             hash = excluded.hash,
             model = excluded.model,
             text = excluded.text,
             embedding_json = excluded.embedding_json,
             metadata = excluded.metadata,
             updated_at = excluded.updated_at`,
          [
            params.id,
            this.agentId,
            params.source,
            params.path,
            params.chunk.startLine,
            params.chunk.endLine,
            params.hash,
            params.model,
            params.chunk.text,
            embeddingJson,
            metadata,
          ],
        );
      } catch {
        // chunks_vec is optional when pgvector is unavailable.
      }
    }
  }

  private async embedChunks(chunks: MemoryChunk[]): Promise<number[][]> {
    if (!this.provider || chunks.length === 0) {
      return chunks.map(() => []);
    }
    const { embeddings, missing } = await this.collectCachedEmbeddings(chunks);
    if (missing.length === 0) {
      return embeddings;
    }
    const missingTexts = missing.map((entry) => entry.chunk.text);
    const embedded = await this.embedBatchWithRetry(missingTexts);
    const toCache: Array<{ hash: string; embedding: number[] }> = [];
    for (let i = 0; i < missing.length; i += 1) {
      const target = missing[i];
      const vector = embedded[i] ?? [];
      if (!target) {
        continue;
      }
      embeddings[target.index] = vector;
      toCache.push({ hash: target.chunk.hash, embedding: vector });
    }
    await this.upsertEmbeddingCache(toCache);
    return embeddings;
  }

  private async collectCachedEmbeddings(chunks: MemoryChunk[]): Promise<{
    embeddings: number[][];
    missing: Array<{ index: number; chunk: MemoryChunk }>;
  }> {
    if (!this.cache.enabled || !this.provider) {
      return {
        embeddings: chunks.map(() => []),
        missing: chunks.map((chunk, index) => ({ index, chunk })),
      };
    }
    const uniqueHashes = Array.from(
      new Set(
        chunks
          .map((chunk) => chunk.hash)
          .filter((hash): hash is string => typeof hash === "string" && hash.length > 0),
      ),
    );
    if (uniqueHashes.length === 0) {
      return {
        embeddings: chunks.map(() => []),
        missing: chunks.map((chunk, index) => ({ index, chunk })),
      };
    }
    const result = await query<{ hash: string; embedding: string }>(
      `SELECT hash, embedding
         FROM embedding_cache
        WHERE provider = $1
          AND model = $2
          AND provider_key = $3
          AND hash = ANY($4::text[])`,
      [this.provider.id, this.provider.model, this.providerKey, uniqueHashes],
    );
    const cacheMap = new Map<string, number[]>();
    for (const row of result.rows) {
      cacheMap.set(row.hash, parseEmbedding(row.embedding));
    }

    const embeddings: number[][] = Array.from({ length: chunks.length }, () => []);
    const missing: Array<{ index: number; chunk: MemoryChunk }> = [];
    for (let index = 0; index < chunks.length; index += 1) {
      const chunk = chunks[index];
      if (!chunk) {
        continue;
      }
      const cached = cacheMap.get(chunk.hash);
      if (cached && cached.length > 0) {
        embeddings[index] = cached;
        continue;
      }
      missing.push({ index, chunk });
    }
    return { embeddings, missing };
  }

  private async upsertEmbeddingCache(
    entries: Array<{ hash: string; embedding: number[] }>,
  ): Promise<void> {
    if (!this.cache.enabled || !this.provider || entries.length === 0) {
      return;
    }
    for (const entry of entries) {
      await query(
        `INSERT INTO embedding_cache (
           provider, model, provider_key, hash, embedding, dims, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, now())
         ON CONFLICT(provider, model, provider_key, hash) DO UPDATE SET
           embedding = excluded.embedding,
           dims = excluded.dims,
           updated_at = excluded.updated_at`,
        [
          this.provider.id,
          this.provider.model,
          this.providerKey,
          entry.hash,
          JSON.stringify(entry.embedding),
          entry.embedding.length,
        ],
      );
    }
  }

  private async pruneEmbeddingCacheIfNeeded(): Promise<void> {
    if (!this.cache.enabled) {
      return;
    }
    const max = this.cache.maxEntries;
    if (!max || max <= 0) {
      return;
    }
    const countResult = await query<{ count: string }>(
      `SELECT count(*)::text AS count FROM embedding_cache`,
    );
    const total = Number.parseInt(countResult.rows[0]?.count ?? "0", 10);
    if (!Number.isFinite(total) || total <= max) {
      return;
    }
    const excess = total - max;
    await query(
      `DELETE FROM embedding_cache
        WHERE (provider, model, provider_key, hash) IN (
          SELECT provider, model, provider_key, hash
            FROM embedding_cache
           ORDER BY updated_at ASC
           LIMIT $1
        )`,
      [excess],
    );
  }

  private async embedBatchWithRetry(texts: string[]): Promise<number[][]> {
    if (!this.provider) {
      throw new Error("Cannot embed batch in FTS-only mode (no embedding provider)");
    }
    if (texts.length === 0) {
      return [];
    }
    let attempt = 0;
    let delayMs = EMBEDDING_RETRY_BASE_DELAY_MS;
    while (true) {
      try {
        const timeoutMs = this.resolveEmbeddingTimeout("batch");
        return await this.withTimeout(
          this.provider.embedBatch(texts),
          timeoutMs,
          `memory embeddings batch timed out after ${Math.round(timeoutMs / 1000)}s`,
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const retryable =
          /rate[_ ]limit|too many requests|429|resource has been exhausted|5\d\d|cloudflare/i.test(
            message,
          );
        if (!retryable || attempt >= EMBEDDING_RETRY_MAX_ATTEMPTS) {
          throw err;
        }
        const jitter = Math.round(delayMs * (1 + Math.random() * 0.2));
        const waitMs = Math.min(EMBEDDING_RETRY_MAX_DELAY_MS, jitter);
        await new Promise((resolve) => setTimeout(resolve, waitMs));
        attempt += 1;
        delayMs *= 2;
      }
    }
  }

  private async embedQueryWithTimeout(text: string): Promise<number[]> {
    if (!this.provider) {
      throw new Error("Cannot embed query in FTS-only mode (no embedding provider)");
    }
    const timeoutMs = this.resolveEmbeddingTimeout("query");
    return await this.withTimeout(
      this.provider.embedQuery(text),
      timeoutMs,
      `memory embeddings query timed out after ${Math.round(timeoutMs / 1000)}s`,
    );
  }

  private resolveEmbeddingTimeout(kind: "query" | "batch"): number {
    const isLocal = this.provider?.id === "local";
    if (kind === "query") {
      return isLocal ? EMBEDDING_QUERY_TIMEOUT_LOCAL_MS : EMBEDDING_QUERY_TIMEOUT_REMOTE_MS;
    }
    return isLocal ? EMBEDDING_BATCH_TIMEOUT_LOCAL_MS : EMBEDDING_BATCH_TIMEOUT_REMOTE_MS;
  }

  private async withTimeout<T>(
    promise: Promise<T>,
    timeoutMs: number,
    message: string,
  ): Promise<T> {
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      return await promise;
    }
    let timer: NodeJS.Timeout | null = null;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), timeoutMs);
    });
    try {
      return (await Promise.race([promise, timeoutPromise])) as T;
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  }

  async readFile(params: {
    relPath: string;
    from?: number;
    lines?: number;
  }): Promise<{ text: string; path: string }> {
    const rawPath = params.relPath.trim();
    if (!rawPath) {
      throw new Error("path required");
    }
    const absPath = path.isAbsolute(rawPath)
      ? path.resolve(rawPath)
      : path.resolve(this.workspaceDir, rawPath);
    const relPath = path.relative(this.workspaceDir, absPath).replace(/\\/g, "/");
    const inWorkspace =
      relPath.length > 0 && !relPath.startsWith("..") && !path.isAbsolute(relPath);
    const allowedWorkspace = inWorkspace && isMemoryPath(relPath);
    let allowedAdditional = false;
    if (!allowedWorkspace && this.settings.extraPaths.length > 0) {
      const additionalPaths = normalizeExtraMemoryPaths(
        this.workspaceDir,
        this.settings.extraPaths,
      );
      for (const additionalPath of additionalPaths) {
        try {
          const stat = await fs.lstat(additionalPath);
          if (stat.isSymbolicLink()) {
            continue;
          }
          if (stat.isDirectory()) {
            if (absPath === additionalPath || absPath.startsWith(`${additionalPath}${path.sep}`)) {
              allowedAdditional = true;
              break;
            }
            continue;
          }
          if (stat.isFile() && absPath === additionalPath && absPath.endsWith(".md")) {
            allowedAdditional = true;
            break;
          }
        } catch {
          // Ignore unreadable additional paths.
        }
      }
    }
    if (!allowedWorkspace && !allowedAdditional) {
      throw new Error("path required");
    }
    if (!absPath.endsWith(".md")) {
      throw new Error("path required");
    }
    const statResult = await statRegularFile(absPath);
    if (statResult.missing) {
      return { text: "", path: relPath };
    }
    let content: string;
    try {
      content = await fs.readFile(absPath, "utf-8");
    } catch (err) {
      if (isFileMissingError(err)) {
        return { text: "", path: relPath };
      }
      throw err;
    }
    if (!params.from && !params.lines) {
      return { text: content, path: relPath };
    }
    const lines = content.split("\n");
    const start = Math.max(1, params.from ?? 1);
    const count = Math.max(1, params.lines ?? lines.length);
    const slice = lines.slice(start - 1, start - 1 + count);
    return { text: slice.join("\n"), path: relPath };
  }

  status(): MemoryProviderStatus {
    const searchMode = this.provider ? "hybrid" : "fts-only";
    const providerInfo = this.provider
      ? { provider: this.provider.id, model: this.provider.model }
      : { provider: "none", model: undefined };

    return {
      backend: "builtin",
      files: this.statusCounts.files,
      chunks: this.statusCounts.chunks,
      dirty: this.dirty || this.sessionsDirty,
      workspaceDir: this.workspaceDir,
      dbPath: "postgres",
      provider: providerInfo.provider,
      model: providerInfo.model,
      requestedProvider: this.requestedProvider,
      sources: Array.from(this.sources),
      extraPaths: this.settings.extraPaths,
      sourceCounts: this.statusCounts.sourceCounts,
      cache: this.cache.enabled
        ? {
            enabled: true,
            entries: this.statusCounts.cacheEntries,
            maxEntries: this.cache.maxEntries,
          }
        : { enabled: false, maxEntries: this.cache.maxEntries },
      fts: {
        enabled: this.fts.enabled,
        available: this.fts.available,
        error: this.fts.loadError,
      },
      fallback: this.fallbackReason
        ? { from: this.fallbackFrom ?? "local", reason: this.fallbackReason }
        : undefined,
      vector: {
        enabled: this.vector.enabled,
        available: this.vector.available ?? undefined,
        loadError: this.vector.loadError,
        dims: this.vector.dims,
      },
      custom: {
        searchMode,
        providerUnavailableReason: this.providerUnavailableReason,
        readonlyRecovery: {
          attempts: this.readonlyRecoveryAttempts,
          successes: this.readonlyRecoverySuccesses,
          failures: this.readonlyRecoveryFailures,
          lastError: this.readonlyRecoveryLastError,
        },
      },
    };
  }

  async probeVectorAvailability(): Promise<boolean> {
    if (!this.provider || !this.vector.enabled) {
      return false;
    }
    if (this.vector.available === null) {
      await this.refreshVectorAvailability();
    }
    return this.vector.available === true;
  }

  async probeEmbeddingAvailability(): Promise<MemoryEmbeddingProbeResult> {
    if (!this.provider) {
      return {
        ok: false,
        error: this.providerUnavailableReason ?? "No embedding provider available (FTS-only mode)",
      };
    }
    try {
      await this.embedBatchWithRetry(["ping"]);
      return { ok: true };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return { ok: false, error: message };
    }
  }

  async close(): Promise<void> {
    if (this.closed) {
      return;
    }
    this.closed = true;
    if (this.sessionWatchTimer) {
      clearTimeout(this.sessionWatchTimer);
      this.sessionWatchTimer = null;
    }
    if (this.intervalTimer) {
      clearInterval(this.intervalTimer);
      this.intervalTimer = null;
    }
    if (this.sessionUnsubscribe) {
      this.sessionUnsubscribe();
      this.sessionUnsubscribe = null;
    }
    if (this.syncPromise) {
      try {
        await this.syncPromise;
      } catch {
        // Ignore pending sync failures while shutting down.
      }
    }
    PG_INDEX_CACHE.delete(this.cacheKey);
  }

  private ensureSessionListener(): void {
    if (!this.sources.has("sessions") || this.sessionUnsubscribe) {
      return;
    }
    this.sessionUnsubscribe = onSessionTranscriptUpdate((update) => {
      if (this.closed) {
        return;
      }
      const sessionRef = update.sessionFile.trim();
      if (!sessionRef) {
        return;
      }
      const parsed = parseDbTranscriptRef(sessionRef);
      if (parsed) {
        this.sessionsDirtyRefs.add(sessionRef);
      } else if (sessionRef.endsWith(".jsonl")) {
        this.sessionsDirtyRefs.add(sessionRef);
      } else {
        return;
      }
      this.sessionsDirty = true;
      if (this.sessionWatchTimer) {
        return;
      }
      this.sessionWatchTimer = setTimeout(() => {
        this.sessionWatchTimer = null;
        void this.sync({ reason: "session-delta" }).catch((err) => {
          log.warn(`memory sync failed (session-delta): ${String(err)}`);
        });
      }, SESSION_DIRTY_DEBOUNCE_MS);
    });
  }

  private ensureIntervalSync(): void {
    const minutes = this.settings.sync.intervalMinutes;
    if (!minutes || minutes <= 0 || this.intervalTimer) {
      return;
    }
    const ms = minutes * 60 * 1000;
    this.intervalTimer = setInterval(() => {
      void this.sync({ reason: "interval" }).catch((err) => {
        log.warn(`memory sync failed (interval): ${String(err)}`);
      });
    }, ms);
  }

  private async refreshVectorAvailability(): Promise<void> {
    if (!this.vector.enabled) {
      this.vector.available = false;
      return;
    }
    try {
      const extension = await query<{ exists: boolean }>(
        `SELECT EXISTS(SELECT 1 FROM pg_type WHERE typname = 'vector') AS exists`,
      );
      const hasVectorType = Boolean(extension.rows[0]?.exists);
      if (!hasVectorType) {
        this.vector.available = false;
        this.vector.loadError = "pgvector extension is not available";
        return;
      }
      const tableResult = await query<{ exists: boolean }>(
        `SELECT EXISTS(
           SELECT 1
             FROM information_schema.tables
            WHERE table_schema = 'public'
              AND table_name = 'chunks_vec'
         ) AS exists`,
      );
      const hasTable = Boolean(tableResult.rows[0]?.exists);
      this.vector.available = hasTable;
      if (!hasTable) {
        this.vector.loadError = "chunks_vec table is not available";
      } else {
        this.vector.loadError = undefined;
      }
    } catch (err) {
      this.vector.available = false;
      this.vector.loadError = err instanceof Error ? err.message : String(err);
    }
  }

  private async readMeta(): Promise<MemoryIndexMeta | null> {
    const result = await query<{
      model: string;
      provider: string;
      provider_key: string;
      sources: unknown;
      chunk_tokens: number;
      chunk_overlap: number;
      vector_dims: number | null;
    }>(
      `SELECT
         model,
         provider,
         provider_key,
         sources,
         chunk_tokens,
         chunk_overlap,
         NULL::integer AS vector_dims
       FROM memory_meta
       WHERE agent_id = $1`,
      [this.agentId],
    );
    const row = result.rows[0];
    if (!row) {
      return null;
    }
    return {
      model: row.model,
      provider: row.provider,
      providerKey: row.provider_key,
      sources: normalizeMemorySources(row.sources),
      chunkTokens: row.chunk_tokens,
      chunkOverlap: row.chunk_overlap,
      vectorDims: row.vector_dims ?? undefined,
    };
  }

  private async writeMeta(meta: MemoryIndexMeta): Promise<void> {
    await query(
      `INSERT INTO memory_meta (
         agent_id, model, provider, provider_key, sources, chunk_tokens, chunk_overlap, updated_at
       ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, now())
       ON CONFLICT(agent_id) DO UPDATE SET
         model = excluded.model,
         provider = excluded.provider,
         provider_key = excluded.provider_key,
         sources = excluded.sources,
         chunk_tokens = excluded.chunk_tokens,
         chunk_overlap = excluded.chunk_overlap,
         updated_at = excluded.updated_at`,
      [
        this.agentId,
        meta.model,
        meta.provider,
        meta.providerKey ?? "",
        JSON.stringify(meta.sources ?? ["memory"]),
        meta.chunkTokens,
        meta.chunkOverlap,
      ],
    );
  }

  private resolveConfiguredSourcesForMeta(): MemorySource[] {
    const normalized = Array.from(this.sources)
      .filter((source): source is MemorySource => source === "memory" || source === "sessions")
      .toSorted();
    return normalized.length > 0 ? normalized : ["memory"];
  }

  private metaSourcesDiffer(meta: MemoryIndexMeta, configuredSources: MemorySource[]): boolean {
    const metaSources = normalizeMemorySources(meta.sources);
    if (metaSources.length !== configuredSources.length) {
      return true;
    }
    return metaSources.some((source, index) => source !== configuredSources[index]);
  }

  private async readStoredFileHash(
    pathValue: string,
    source: MemorySource,
  ): Promise<string | null> {
    const result = await query<{ hash: string }>(
      `SELECT hash
         FROM memory_files
        WHERE agent_id = $1
          AND path = $2
          AND source = $3`,
      [this.agentId, pathValue, source],
    );
    return result.rows[0]?.hash ?? null;
  }

  private async deleteIndexedPath(pathValue: string, source: MemorySource): Promise<void> {
    await query(
      `DELETE FROM memory_files
        WHERE agent_id = $1
          AND path = $2
          AND source = $3`,
      [this.agentId, pathValue, source],
    );
    await query(
      `DELETE FROM chunks_fts
        WHERE agent_id = $1
          AND path = $2
          AND source = $3`,
      [this.agentId, pathValue, source],
    );
    try {
      await query(
        `DELETE FROM chunks_vec
          WHERE agent_id = $1
            AND path = $2
            AND source = $3`,
        [this.agentId, pathValue, source],
      );
    } catch {
      // chunks_vec may not exist without pgvector.
    }
  }

  private async refreshStatusCounts(): Promise<void> {
    try {
      const filesResult = await query<{ count: string }>(
        `SELECT count(*)::text AS count
           FROM memory_files
          WHERE agent_id = $1`,
        [this.agentId],
      );
      const chunksResult = await query<{ count: string }>(
        `SELECT count(*)::text AS count
           FROM chunks_fts
          WHERE agent_id = $1`,
        [this.agentId],
      );
      const fileBySourceResult = await query<{ source: string; count: string }>(
        `SELECT source, count(*)::text AS count
           FROM memory_files
          WHERE agent_id = $1
          GROUP BY source`,
        [this.agentId],
      );
      const chunkBySourceResult = await query<{ source: string; count: string }>(
        `SELECT source, count(*)::text AS count
           FROM chunks_fts
          WHERE agent_id = $1
          GROUP BY source`,
        [this.agentId],
      );
      const cacheCountResult = await query<{ count: string }>(
        `SELECT count(*)::text AS count FROM embedding_cache`,
      );

      const bySource = new Map<MemorySource, { files: number; chunks: number }>();
      for (const row of fileBySourceResult.rows) {
        const source = row.source === "sessions" ? "sessions" : "memory";
        bySource.set(source, {
          files: Number.parseInt(row.count, 10) || 0,
          chunks: bySource.get(source)?.chunks ?? 0,
        });
      }
      for (const row of chunkBySourceResult.rows) {
        const source = row.source === "sessions" ? "sessions" : "memory";
        const existing = bySource.get(source) ?? { files: 0, chunks: 0 };
        existing.chunks = Number.parseInt(row.count, 10) || 0;
        bySource.set(source, existing);
      }

      this.statusCounts = {
        files: Number.parseInt(filesResult.rows[0]?.count ?? "0", 10) || 0,
        chunks: Number.parseInt(chunksResult.rows[0]?.count ?? "0", 10) || 0,
        sourceCounts: Array.from(bySource.entries()).map(([source, counts]) => ({
          source,
          files: counts.files,
          chunks: counts.chunks,
        })),
        cacheEntries: Number.parseInt(cacheCountResult.rows[0]?.count ?? "0", 10) || 0,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.fts.loadError = message;
    }
  }

  private computeProviderKey(): string {
    if (!this.provider) {
      return hashText(JSON.stringify({ provider: "none", model: "fts-only" }));
    }
    if (this.provider.id === "openai" && this.openAi) {
      const entries = Object.entries(this.openAi.headers)
        .filter(([key]) => key.toLowerCase() !== "authorization")
        .toSorted(([left], [right]) => left.localeCompare(right))
        .map(([key, value]) => [key, value]);
      return hashText(
        JSON.stringify({
          provider: "openai",
          baseUrl: this.openAi.baseUrl,
          model: this.openAi.model,
          headers: entries,
        }),
      );
    }
    if (this.provider.id === "gemini" && this.gemini) {
      const entries = Object.entries(this.gemini.headers)
        .filter(([key]) => {
          const lower = key.toLowerCase();
          return lower !== "authorization" && lower !== "x-goog-api-key";
        })
        .toSorted(([left], [right]) => left.localeCompare(right))
        .map(([key, value]) => [key, value]);
      return hashText(
        JSON.stringify({
          provider: "gemini",
          baseUrl: this.gemini.baseUrl,
          model: this.gemini.model,
          headers: entries,
        }),
      );
    }
    return hashText(JSON.stringify({ provider: this.provider.id, model: this.provider.model }));
  }
}
