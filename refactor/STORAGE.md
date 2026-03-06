# Storage & Memory — Cloud Architecture

> **Context**: LlamaClaw is already deployed (Vercel frontend, Railway backend). The cloud deployment is the test environment — agents run sandboxed on Railway rather than on a local machine. The upstream source code has file-based defaults inherited from OpenClaw; on Railway these paths are ephemeral and do not persist across restarts. This document maps every storage dependency and defines the target implementation to replace them.
>
> **Railway services**:
>
> - `llamaclaw` — gateway service (this codebase)
> - `NoDramaLlama` — Railway-hosted internal LLM service with two models stored on a Railway volume; the primary inference endpoint
> - `PostgreSQL` — shared database
>
> External LLM API keys (Anthropic, OpenAI, Gemini, etc.) are emergency-only and not part of the baseline runtime path.

---

## Upstream Source Code Defaults (Replace These)

The source code currently defaults to a local filesystem layout. On Railway, any writes to these paths are lost on redeploy or restart — they must all be replaced:

```
~/.llamaclaw/
├── llamaclaw.json              # → Railway env vars + PostgreSQL
├── credentials/
│   └── oauth.json              # → PostgreSQL (encrypted column)
├── agents/{agentId}/
│   ├── sessions/
│   │   ├── sessions.json       # → PostgreSQL (JSONB table)
│   │   ├── {sessionId}.jsonl   # → PostgreSQL messages table
│   │   └── {sessionId}-topic-{topicId}.jsonl
│   └── agent/
│       ├── memory.db           # → PostgreSQL (pgvector)
│       ├── auth-profiles.json  # → PostgreSQL (encrypted column)
│       └── workspace/          # → PostgreSQL (JSONB)
├── media/                      # → In-memory Map (2-min TTL)
└── logs/
    └── *.log                   # → stdout → Railway logs

/tmp/llamaclaw-{uid}/           # → Remove (Railway handles process lifecycle)
```

**Path env vars policy** (`src/config/paths.ts`):

- Keep `LLAMACLAW_STATE_DIR` for Railway volume-backed WhatsApp session persistence.
- In Railway mode, ignore `LLAMACLAW_CONFIG_PATH`, `LLAMACLAW_HOME`, and `LLAMACLAW_OAUTH_DIR` via explicit path guardrails (`resolveConfigPath()`/`resolveOAuthDir()` throw; state/config candidates ignore local-only overrides).

---

## 1. Config

| Item                | Detail                                                  |
| ------------------- | ------------------------------------------------------- |
| **Source default**  | `~/.llamaclaw/llamaclaw.json` (JSON5)                   |
| **Loaded by**       | `src/config/io.ts` → `loadConfig()`                     |
| **Saved by**        | `src/config/io.ts` → `updateConfig()`                   |
| **In-memory cache** | Yes — lazy-loaded, invalidated on write or mtime change |

**Top-level config shape**:

```json
{
  "gateway": { "port": 18789, "auth": { "token": "...", "password": "..." } },
  "agents": { "defaults": { "model": "claude-opus-4-6", "maxConcurrent": 4 } },
  "logging": { "level": "info", "file": "...", "maxFileBytes": 500000000 },
  "credentials": { "OPENAI_API_KEY": "...", "ANTHROPIC_API_KEY": "..." },
  "channels": { "telegram": { "token": "..." }, "discord": { "token": "..." } },
  "memory": { "provider": "local", "enabled": true },
  "env": { "CUSTOM_VAR": "value" }
}
```

**Target**: Replace `loadConfig()` / `updateConfig()` with Railway env vars as the primary source. Non-secret structured config (agent defaults, channel config) can live in a PostgreSQL config table. Expose an admin API for runtime updates (mirrors `llamaclaw config set`).

---

## 2. Session Storage

### 2a. Session Metadata

| Item               | Detail                                                              |
| ------------------ | ------------------------------------------------------------------- |
| **Source default** | `~/.llamaclaw/agents/{agentId}/sessions/sessions.json`              |
| **Format**         | JSON — `Record<sessionKey, SessionEntry>`                           |
| **Schema**         | `src/config/sessions/types.ts`                                      |
| **Cache**          | In-memory Map, **45-second TTL** (`LLAMACLAW_SESSION_CACHE_TTL_MS`) |
| **Write locking**  | Promise-queue per storePath (`src/agents/session-write-lock.ts`)    |

**SessionEntry fields** (key subset):

```ts
{
  sessionId: string;
  updatedAt: number;
  sessionFile?: string;       // path to .jsonl transcript
  channel?: string;
  deliveryContext?: DeliveryContext;
  model?: string;             // per-session model override
  maxTokens?: number;
  systemPrompt?: string;
}
```

**Target**: PostgreSQL table with a JSONB column for the full entry, indexed on `(agentId, sessionKey)`. Replace the file write-lock queue with `SELECT ... FOR UPDATE` or advisory locks. Keep the in-memory Map cache as-is (single Railway instance; no Redis needed).

### 2b. Session Transcripts

| Item               | Detail                                                       |
| ------------------ | ------------------------------------------------------------ |
| **Source default** | `~/.llamaclaw/agents/{agentId}/sessions/{sessionId}.jsonl`   |
| **Format**         | JSONL — one message per line                                 |
| **Written by**     | Append during agent runs                                     |
| **Read by**        | `src/memory/session-files.ts` → `listSessionFilesForAgent()` |

**Line format**:

```jsonl
{"type":"message","message":{"role":"user","content":"Hello"}}
{"type":"message","message":{"role":"assistant","content":"Hi!"}}
```

**Target**: PostgreSQL `messages` table — one row per message, indexed on `(session_id, created_at)`. Replaces the append-to-file pattern with `INSERT`; replaces file reads with a `SELECT ... ORDER BY created_at`. No object storage needed.

---

## 3. Vector Memory Database

| Item             | Detail                                                                  |
| ---------------- | ----------------------------------------------------------------------- |
| **Target**       | Railway PostgreSQL with `pgvector` extension enabled                    |
| **Class**        | `MemoryIndexManager` in `src/memory/manager.ts` (to be refactored)      |
| **Global cache** | `INDEX_CACHE: Map<cacheKey, MemoryIndexManager>` (no TTL, app lifetime) |
| **Dedup map**    | `INDEX_CACHE_PENDING` prevents concurrent init races                    |

**Target schema** (Railway PostgreSQL):

| Table             | Purpose                      | Key Columns                                               |
| ----------------- | ---------------------------- | --------------------------------------------------------- |
| `chunks_vec`      | Vector embeddings (pgvector) | `id`, `embedding vector(N)`, `text`, `metadata`, `source` |
| `chunks_fts`      | Full-text search             | `text` — PostgreSQL `tsvector` + GIN index                |
| `embedding_cache` | Embedding response cache     | `hash`, `provider`, `embedding`, `cached_at`              |

**Refactor notes**:

- Enable the `vector` extension on Railway PostgreSQL: `CREATE EXTENSION IF NOT EXISTS vector;`
- `chokidar.FSWatcher` (watches local files for reindex) must be replaced with a webhook/event-driven trigger — no local filesystem on Railway
- `node:sqlite` and `sqlite-vec` dependencies can be removed

---

## 4. Credentials Storage

### 4a. OAuth Tokens

| Item               | Detail                                           |
| ------------------ | ------------------------------------------------ |
| **Source default** | `~/.llamaclaw/credentials/oauth.json`            |
| **Schema**         | `Record<provider, { access, refresh, expires }>` |
| **Resolved by**    | `resolveOAuthPath()` in `src/config/paths.ts`    |

**Target**: Store in PostgreSQL encrypted with `pgcrypto` (PostgreSQL built-in extension — no external service). Refresh token rotation handled in application code; static tokens stored as Railway env vars.

### 4b. Auth Profiles (API Keys / Chutes)

| Item               | Detail                                                   |
| ------------------ | -------------------------------------------------------- |
| **Source default** | `~/.llamaclaw/agents/{agentId}/agent/auth-profiles.json` |
| **Purpose**        | Round-robin API key pools with cooldown tracking         |
| **TTL cache**      | Per-call via `loadAuthProfilesStore()`                   |
| **Write**          | Full-file replacement via `saveAuthProfilesStore()`      |

**Target**: PostgreSQL — encrypted JSONB column for the key pool, `cooldown_until TIMESTAMPTZ` column for cooldown state. No Redis needed for a single Railway instance.

### 4c. CLI Credential Forwarding

The source code can read credentials from local CLI tools:

| Source         | File                             |
| -------------- | -------------------------------- |
| Claude CLI     | `~/.claude/.credentials.json`    |
| Codex CLI      | `~/.codex/auth.json`             |
| Qwen CLI       | `~/.qwen/oauth_creds.json`       |
| MiniMax CLI    | `~/.minimax/oauth_creds.json`    |
| macOS Keychain | `security find-generic-password` |

**Target**: Remove these code paths entirely. On Railway all credentials come from environment variables.

### 4d. Gateway Auth

**Precedence** (highest to lowest):

1. Explicit auth parameter
2. `LLAMACLAW_GATEWAY_TOKEN` env var
3. Config `gateway.auth.token`
4. Legacy remote fallback (to remove in cloud-only cleanup)

**Target**: Use `LLAMACLAW_GATEWAY_TOKEN` Railway env var. Remove the config-file fallback path.

---

## 5. Logging

| Item               | Detail                                                           |
| ------------------ | ---------------------------------------------------------------- |
| **Source default** | `~/.llamaclaw/logs/` — rolling JSONL, 500 MB cap, daily rotation |
| **Write**          | `appendFileSync()` (synchronous)                                 |
| **Logger**         | `tslog` with custom file transport (`src/logging/logger.ts`)     |

**Target**: Remove the file transport entirely. Structured stdout logging is already supported via `createSubsystemLogger()` — ship directly to Railway's built-in log drain. No file rotation needed.

---

## 6. Media Cache

| Item               | Detail                                                                   |
| ------------------ | ------------------------------------------------------------------------ |
| **Source default** | `~/.llamaclaw/media/` — `{original}---{uuid}.{ext}`, 2-min TTL, 5 MB max |
| **Code**           | `src/media/store.ts`                                                     |

**Target**: In-memory `Map` with a 2-minute TTL cleanup timer — no external storage needed. The `downloadToFile()` → `readMediaFile()` pattern becomes: download to buffer → store in Map → return buffer directly. Map is cleared on process restart, which is fine (media is re-fetched on next access). No object storage, no cost.

---

## 7. In-Memory State

Process-level singletons — fine for a single Railway instance, require no changes.

| Cache         | Location                                                 | TTL                   | Notes                                 |
| ------------- | -------------------------------------------------------- | --------------------- | ------------------------------------- |
| Session store | `src/config/sessions/store.ts` `SESSION_STORE_CACHE` Map | 45s                   | Keyed by storePath                    |
| Memory index  | `src/memory/manager.ts` `INDEX_CACHE` Map                | App lifetime          | Keyed by `agentId:workspace:settings` |
| Auth profile  | `src/agents/auth-profiles/`                              | Per-call TTL          | Per-agent                             |
| Config        | `src/config/config.ts`                                   | Until write           | Lazy-loaded singleton                 |
| Logger        | `src/logging/state.ts`                                   | Until settings change | Singleton                             |

The LLM service (separate Railway service) communicates over HTTP and does not share this process memory — no conflict. See scaling note at end of document if this changes.

> **Remove**: `CLI creds` cache in `src/agents/cli-credentials.ts` — local CLI forwarding is being removed entirely.

---

## 8. Command Queue (In-Memory)

| Item                  | Detail                                                            |
| --------------------- | ----------------------------------------------------------------- |
| **Location**          | `src/process/command-queue.ts`                                    |
| **Type**              | `Map<laneName, LaneState>` — pure in-memory                       |
| **Default lanes**     | `main` (4 concurrent), `cron` (1), `subagent` (8)                 |
| **Per-session lanes** | `session:{sessionKey}` (1 each) — serializes messages per session |
| **Persistence**       | None — queue is lost on restart                                   |

**Target**: Keep in-memory as-is for a single Railway process. If durable queuing is needed in future (survive restarts, cross-replica serialization), use `pg-boss` — a PostgreSQL-native job queue requiring no additional Railway services.

---

## 9. Environment Variables Reference

### Gateway & Network

| Variable                         | Purpose                | Default               |
| -------------------------------- | ---------------------- | --------------------- |
| `LLAMACLAW_GATEWAY_PORT`         | Listen port            | `18789`               |
| `LLAMACLAW_GATEWAY_TOKEN`        | Auth token             | (required on Railway) |
| `LLAMACLAW_GATEWAY_PASSWORD`     | Auth password          | (optional)            |
| `LLAMACLAW_SESSION_CACHE_TTL_MS` | Session cache TTL      | `45000`               |
| `LLAMACLAW_DISABLE_BONJOUR`      | Disable mDNS discovery | set `true` on Railway |

### LLM Endpoints

| Variable           | Purpose                                                                                       |
| ------------------ | --------------------------------------------------------------------------------------------- |
| `NODRAMALLAMA_URL` | Primary inference endpoint — `http://nodramallama.railway.internal` (Railway private network) |

### External LLM API Keys (Emergency Use Only)

Not part of the baseline Railway runtime path. Keep unset unless a maintainer explicitly enables a temporary emergency path.

| Variable                                   | Purpose                                  |
| ------------------------------------------ | ---------------------------------------- |
| `OPENAI_API_KEY` / `OPENAI_API_KEYS`       | OpenAI (comma-separated for round-robin) |
| `ANTHROPIC_API_KEY` / `ANTHROPIC_API_KEYS` | Anthropic                                |
| `GEMINI_API_KEY` / `GEMINI_API_KEYS`       | Google Gemini                            |

### Channel Tokens

| Variable                             | Purpose          |
| ------------------------------------ | ---------------- |
| `TELEGRAM_BOT_TOKEN`                 | Telegram channel |
| `DISCORD_BOT_TOKEN`                  | Discord channel  |
| `SLACK_BOT_TOKEN`, `SLACK_APP_TOKEN` | Slack channel    |

### Logging

| Variable                       | Purpose                                   | Default |
| ------------------------------ | ----------------------------------------- | ------- |
| `LLAMACLAW_LOG_LEVEL`          | Console log level                         | `info`  |
| `LLAMACLAW_FILE_LOG_LEVEL`     | Remove — file logging not used on Railway | —       |
| `LLAMACLAW_MAX_LOG_FILE_BYTES` | Remove — file logging not used on Railway | —       |

### Remove Entirely (local-only, not applicable on Railway)

`LLAMACLAW_STATE_DIR` is intentionally excluded from this list because Railway WhatsApp auth persistence depends on it.

| Variable                   | Reason                                                         |
| -------------------------- | -------------------------------------------------------------- |
| `LLAMACLAW_CONFIG_PATH`    | Ignored in Railway mode (no config file)                       |
| `LLAMACLAW_HOME`           | Ignored in Railway mode (no home-dir path resolution)          |
| `LLAMACLAW_OAUTH_DIR`      | Ignored in Railway mode (OAuth/auth profiles in DB path model) |
| `LLAMACLAW_LAUNCHD_LABEL`  | macOS-only                                                     |
| `LLAMACLAW_SYSTEMD_UNIT`   | Linux service — Railway handles process                        |
| `LLAMACLAW_NO_RESPAWN`     | Railway handles restarts                                       |
| `LLAMACLAW_LOAD_SHELL_ENV` | No shell env on Railway                                        |
| `LLAMACLAW_NIX_MODE`       | Not applicable                                                 |

---

## 10. Key Files for Refactor

| Component          | Files                                                                                                 | Priority |
| ------------------ | ----------------------------------------------------------------------------------------------------- | -------- |
| Path resolution    | `src/config/paths.ts`, `src/infra/home-dir.ts`                                                        | P0       |
| Config load/save   | `src/config/io.ts`, `src/config/config.ts`                                                            | P0       |
| Session store      | `src/config/sessions/store.ts`, `src/config/sessions/session-file.ts`, `src/config/sessions/types.ts` | P0       |
| Memory / vector DB | `src/memory/manager.ts`, `src/memory/sqlite.ts`, `src/memory/memory-schema.ts`                        | P1       |
| Credentials        | `src/agents/cli-credentials.ts` (remove), `src/gateway/credentials.ts`, `src/agents/auth-profiles/`   | P1       |
| Media              | `src/media/store.ts`                                                                                  | P1       |
| Logging            | `src/logging/logger.ts`, `src/config/logging.ts`                                                      | P2       |

---

## 11. Storage Architecture Summary

| Component                    | Implementation                                                 | Effort |
| ---------------------------- | -------------------------------------------------------------- | ------ |
| Config                       | Railway env vars + PostgreSQL config table                     | Low    |
| Session metadata             | Railway PostgreSQL — JSONB table                               | Medium |
| Session transcripts          | Railway PostgreSQL — `messages` table                          | Medium |
| Vector memory + FTS          | Railway PostgreSQL — pgvector extension                        | High   |
| Embedding cache              | Railway PostgreSQL — `embedding_cache` table                   | Low    |
| OAuth tokens                 | Railway PostgreSQL — encrypted column                          | Medium |
| Auth profiles + cooldowns    | Railway PostgreSQL — encrypted JSONB + `cooldown_until` column | Medium |
| CLI credential forwarding    | Remove entirely                                                | Low    |
| Logging                      | Stdout → Railway built-in logs                                 | Low    |
| Media cache                  | In-memory Map with 2-min TTL cleanup timer                     | Low    |
| In-memory caches             | Keep as-is (single Railway instance)                           | None   |
| Command queue                | Keep in-memory as-is; `pg-boss` if durable queue needed later  | None   |
| mDNS / Bonjour / launchd     | Remove entirely                                                | Low    |
| Gateway lock files in `/tmp` | Remove — Railway handles process lifecycle                     | Low    |

---

## 12. Redis — Not Needed; Easily Added If Scaling Requires It

The current architecture (single Railway gateway service + separate LLM service) has no need for Redis. All caching is in-memory within the single gateway process; the LLM service communicates over HTTP and does not share process state.

**Redis becomes relevant only if** the gateway is scaled to multiple Railway replicas, at which point the session cache, auth profile cooldowns, and command queue would need to move out of process memory.

When that time comes, Railway offers a managed Redis service that can be added with no infrastructure changes:

| Component                             | In-memory → Redis swap    |
| ------------------------------------- | ------------------------- |
| Session cache (`SESSION_STORE_CACHE`) | `ioredis` with 45s TTL    |
| Auth profile cooldowns                | Redis key with `EXPIREAT` |
| Command queue                         | BullMQ on Railway Redis   |

Until then: **one PostgreSQL database, no Redis**.

---

## 13. Implementation Checklist

### Phase 0 — Railway PostgreSQL Setup (prerequisite for everything)

- [x] Provision PostgreSQL service in Railway project
- [x] Swap Postgres image to `pgvector/pgvector:pg17` (Railway dashboard → Postgres service → Settings → Image) — standard Railway image does not include pgvector
- [x] After redeploy, enable pgvector: `CREATE EXTENSION IF NOT EXISTS vector;` then verify with `SELECT extname FROM pg_extension WHERE extname = 'vector';`
- [x] Enable pgcrypto for credential encryption: `CREATE EXTENSION IF NOT EXISTS pgcrypto;`
- [x] Set `DATABASE_URL` env var in LlamaClaw Railway service
- [x] Set `NODRAMALLAMA_URL=http://nodramallama.railway.internal` in LlamaClaw Railway service
- [x] Set `LLAMACLAW_DISABLE_BONJOUR=true` in LlamaClaw Railway service
- [x] Set `LLAMACLAW_GATEWAY_TOKEN` in LlamaClaw Railway service

### Phase 1 — Config & Path Resolution (P0)

- [x] Refactor `src/config/paths.ts` — Railway mode now enforces cloud path semantics: `resolveConfigPath()`/`resolveOAuthDir()` throw, `resolveStateDir()` only honors `LLAMACLAW_STATE_DIR`, and Railway config candidates ignore local-only overrides
- [ ] Refactor `src/infra/home-dir.ts` — home dir detection still present; not yet removed
- [x] Refactor `src/config/io.ts` → `loadConfig()` — Railway mode now requires runtime snapshot initialization and throws instead of falling back to filesystem config reads
- [x] Refactor `src/config/io.ts` → `writeConfigFile()` — confirmed: checks `isRailwayMode()` at line 1397 and calls `updateConfigInDb()` before file write (`src/config/io.ts:1392-1411`)
- [ ] Refactor `src/config/config.ts` — mtime-based cache invalidation still present; not yet removed
- [x] Remove local-only env vars from Railway runtime surface: `LLAMACLAW_CONFIG_PATH`, `LLAMACLAW_HOME`, `LLAMACLAW_OAUTH_DIR` are ignored/blocked in Railway mode (`LLAMACLAW_STATE_DIR` intentionally kept for WhatsApp Volume path)

### Phase 2 — Session Storage (P0)

- [x] Create PostgreSQL `sessions` table — JSONB entry column, indexed on `(store_path, session_key)`
- [~] Refactor `src/config/sessions/store.ts` — DB-backed load/save paths are present in Railway mode, but full transactional lock semantics (`SELECT ... FOR UPDATE`) are still pending
- [x] Create PostgreSQL `messages` table — columns include `session_id`, `store_path`, `role`, `content JSONB`, `raw`, `created_at`; indexed on `(session_id, created_at)`
- [ ] Refactor `src/config/sessions/session-file.ts` — replace `.jsonl` append with `INSERT INTO messages`; replace file read with `SELECT ... ORDER BY created_at`
- [x] Update `src/memory/session-files.ts` → `listSessionFilesForAgent()` — Railway mode queries PostgreSQL `messages` for distinct session ids

### Phase 3 — Vector Memory Database (P1)

- [ ] Create PostgreSQL tables: `chunks_vec` (pgvector), `chunks_fts` (tsvector + GIN index), `embedding_cache`
- [ ] Refactor `src/memory/manager.ts` — replace SQLite init and queries with PostgreSQL/pgvector
- [ ] Refactor `src/memory/sqlite.ts` and `src/memory/memory-schema.ts` — replace with PostgreSQL schema/query helpers
- [ ] Replace `chokidar.FSWatcher` in `MemoryIndexManager` with a webhook or event-driven reindex trigger
- [ ] Remove `node:sqlite` and `sqlite-vec` dependencies from `package.json`

### Phase 4 — Credentials (P1)

- [ ] Create PostgreSQL `oauth_tokens` table — encrypted columns for access, refresh, expires per provider
- [ ] Create PostgreSQL `auth_profiles` table — encrypted JSONB for key pool, `cooldown_until TIMESTAMPTZ` column
- [ ] Refactor `src/gateway/credentials.ts` — replace file read with PostgreSQL
- [ ] Refactor `src/agents/auth-profiles/` — replace `loadAuthProfilesStore()` / `saveAuthProfilesStore()` with PostgreSQL
- [ ] Remove `src/agents/cli-credentials.ts` — delete CLI credential forwarding entirely (Claude CLI, Codex, Qwen, MiniMax, macOS Keychain paths)
- [ ] Refactor `src/config/sessions/types.ts` — remove `sessionFile` path field (no longer a local path)

### Phase 5 — Media Cache (P1)

- [ ] Refactor `src/media/store.ts` — replace local file download/read with in-memory `Map<key, Buffer>` + 2-min TTL cleanup timer (`setTimeout` per entry or a single interval sweep)
- [ ] Remove `0o644` file mode logic (not applicable)
- [ ] Remove any file size cap enforcement tied to disk (5 MB per entry cap can stay as a memory guard)

### Phase 6 — Logging (P2)

- [ ] Refactor `src/logging/logger.ts` — remove file transport (`appendFileSync`), keep structured stdout only
- [ ] Refactor `src/config/logging.ts` — remove rolling file / pruning config
- [ ] Remove `LLAMACLAW_FILE_LOG_LEVEL` and `LLAMACLAW_MAX_LOG_FILE_BYTES` env var handling

### Phase 7 — Remove Local-Only Code (P2)

- [ ] Remove mDNS / Bonjour discovery code
- [ ] Remove launchd / systemd / macOS-specific process management code
- [ ] Remove `/tmp/llamaclaw-{uid}/` gateway lock file logic
- [ ] Remove platform-only env var handling: `LLAMACLAW_LAUNCHD_LABEL`, `LLAMACLAW_SYSTEMD_UNIT`, `LLAMACLAW_NO_RESPAWN`, `LLAMACLAW_LOAD_SHELL_ENV`, `LLAMACLAW_NIX_MODE`
