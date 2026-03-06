# Full Implementation Checklist — Cloud Integration (Phase 1 + Roadmap)

> Cross-reference of FIRST_STAGE.md, STORAGE.md, and CHANNELS.md.
> Audited against actual source code. Use this as the single source of truth.
>
> Legend: ✅ Confirmed in code | ⬜ Not started | 🔧 Partial / needs completion
>
> Policy alignment: this checklist follows `NEVER_LOCAL.md` (cloud-only runtime; no local runtime preservation goals).

---

## Phase 1 — Confirmed Done (Backend)

These items are verified against the actual source files — not just checked in FIRST_STAGE.md.

### A — Config & Path Resolution

| #   | Item                                                                                                                                                                                  | File                                 | Status |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ | ------ |
| A1  | `pg` + `@types/pg` in dependencies                                                                                                                                                    | `package.json`                       | ✅     |
| A2  | `src/infra/db.ts` — lazy Pool, `isDbAvailable()`, `query()`, `getClient()`, `closeDb()`                                                                                               | `src/infra/db.ts`                    | ✅     |
| A3  | `src/infra/db-setup.ts` — `ensureDbSchema()` with `config_entries` + `channel_configs` tables                                                                                         | `src/infra/db-setup.ts`              | ✅     |
| A3b | `ensureDbSchema()` wired into gateway startup                                                                                                                                         | `src/gateway/server.impl.ts:256`     | ✅     |
| A4a | `loadConfigFromDb()` in `src/config/db-config.ts`                                                                                                                                     | `src/config/db-config.ts`            | ✅     |
| A4b | `updateConfigInDb(patch)` in `src/config/db-config.ts`                                                                                                                                | `src/config/db-config.ts`            | ✅     |
| A4c | `buildRailwayConfig()` wired at gateway startup via `setRuntimeConfigSnapshot()`; `loadConfig()` returns snapshot directly, skips file I/O (`src/config/io.ts:1358`)                  | `src/gateway/server.impl.ts:260-261` | ✅     |
| A4d | `writeConfigFile()` checks `isRailwayMode()`, calls `updateConfigInDb()` + `setRuntimeConfigSnapshot()` before returning — no file write on Railway (`src/config/io.ts:1397-1401`)    | `src/config/io.ts`                   | ✅     |
| A5a | `isRailwayMode()` export                                                                                                                                                              | `src/config/paths.ts:66`             | ✅     |
| A5b | `resolveStateDir()` Railway mode returns Volume path, no home dir scan                                                                                                                | `src/config/paths.ts:89`             | ✅     |
| A6  | `LLAMACLAW_STATE_DIR` kept for WhatsApp Volume path in Railway mode                                                                                                                   | `src/config/paths.ts:89`             | ✅     |
| A6⚠ | `LLAMACLAW_CONFIG_PATH`, `LLAMACLAW_HOME`, `LLAMACLAW_OAUTH_DIR` are still read by `paths.ts` without Railway guards — no-ops only because Railway won't have them set, not by design | `src/config/paths.ts`                | 🔧     |
| B5  | Default agent bindings for telegram/whatsapp/slack/discord injected when none exist                                                                                                   | `src/config/db-config.ts:70`         | ✅     |

### B — Channel Integration

| #   | Item                                                                                                        | File                                     | Status |
| --- | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------- | ------ |
| B1  | `src/telegram/http-handler.ts` — `handleTelegramWebhookRequest`, bot registry                               | `src/telegram/http-handler.ts`           | ✅     |
| B2  | `telegram-webhook` stage in gateway HTTP pipeline                                                           | `src/gateway/server-http.ts:476`         | ✅     |
| B3a | `monitorTelegramProvider` calls `setActiveTelegramBotForWebhook()` + `bot.api.setWebhook()` in Railway mode | `src/telegram/monitor.ts:176-211`        | ✅     |
| B3b | `channel.ts startAccount()` branches on `DATABASE_URL` for Railway webhook path                             | `extensions/telegram/src/channel.ts:489` | ✅     |
| B4  | `src/gateway/api/channels.ts` — GET list, GET status, POST config, POST telegram/validate                   | `src/gateway/api/channels.ts`            | ✅     |
| B4b | `channel-api` stage wired in gateway HTTP pipeline                                                          | `src/gateway/server-http.ts:468`         | ✅     |
| B6  | WhatsApp `WA_WEB_AUTH_DIR` derives from `resolveOAuthDir()` → `resolveStateDir()` → Railway Volume          | `src/web/auth-store.ts:13-17`            | ✅     |
| B7  | `src/gateway/api/whatsapp.ts` — connect, qr-stream (SSE), disconnect, status                                | `src/gateway/api/whatsapp.ts`            | ✅     |
| B7b | `whatsapp-api` stage wired in gateway HTTP pipeline                                                         | `src/gateway/server-http.ts:480`         | ✅     |

---

## Phase 1 — Remaining Work (Backend)

### 1.1 Path Guards for Railway Mode

- [x] **`resolveConfigPath()` — throw in Railway mode** (`src/config/paths.ts`)
- [x] **`resolveConfigPathCandidate()` — skip file scan in Railway mode** (`src/config/paths.ts`)
- [x] **`src/infra/gateway-lock.ts` — return null in Railway mode** (no local lock files)
- [x] **`src/logging/config.ts` — return undefined in Railway mode** (no config file)

### 1.2 Railway Env Vars (Manual — Railway Dashboard)

- [ ] Set `TELEGRAM_BOT_TOKEN` — bot token from BotFather
- [ ] Set `TELEGRAM_WEBHOOK_SECRET` — `openssl rand -hex 32`
- [ ] Set `LLAMACLAW_WEBHOOK_BASE_URL` — `https://<your-service>.up.railway.app`
- [ ] Set `LLAMACLAW_STATE_DIR=/data/llamaclaw` — must match Railway Volume mount path
- [ ] Confirm Railway Volume is mounted at `/data` in the llamaclaw service settings
- [ ] Confirm `ANTHROPIC_API_KEY` or `NODRAMALLAMA_URL` is set (agent will fail silently without a model key)

### 1.3 pnpm check (Lint + Format)

- [x] `pnpm tsgo` — zero errors in our files (pre-existing `update-runner.test.ts` syntax error unrelated)
- [x] `pnpm exec oxlint` on all changed files — 0 warnings, 0 errors
- [ ] `pnpm format:fix` blocked by pre-existing `update-runner.test.ts` syntax error; our files are formatted

---

## Phase 1 — Frontend (Vercel) — DONE

### 2.1 Telegram Channel UI

- [x] **Validate button** — calls `POST /api/channels/telegram/validate`; shows bot username on success or error inline
- [x] **Status indicator** — "Connected (as @botname)" when token is valid
- [x] **Error state** — surface inline under the form

### 2.2 WhatsApp Channel UI

- [x] **Connect button** — triggers `POST /api/channels/whatsapp/connect` + SSE stream
- [x] **QR display** — renders `<img>` from SSE `qr` event data URL
- [x] **Pairing success** — on SSE `paired` event: dismiss QR, show "Connected — phone", "Unlink" button
- [x] **Unlink** — `POST /api/channels/whatsapp/disconnect` → reset UI to "Connect" state
- [x] **Reconnect prompt** — shows when `configured && !connected && !busy && !sseActive`
- [x] **Loading/timeout state** — 30s timeout → `whatsappHttpSseError`

### 2.3 Shared Channel UI

- [x] **Health polling** — 30s interval via `startChannelsPolling()` in `app-polling.ts`
- [x] **Error surfacing** — SSE errors + HTTP errors surfaced inline

---

## Phase 1 — Smoke Tests (Required Before Done)

- [ ] `pnpm check` passes with zero errors/warnings
- [ ] `GET /api/channels` returns valid JSON on Railway deploy (curl or browser)
- [ ] Telegram: send `/start` to bot → agent replies (end-to-end)
- [ ] WhatsApp: complete QR scan from UI → send message → agent replies
- [ ] Railway restart → WhatsApp auto-reconnects without new QR (session survives on Volume)
- [ ] WhatsApp phone logs out linked device → UI shows "Reconnect" prompt

---

## Phase 2 — Session Storage (PostgreSQL) — DONE

> Reference: STORAGE.md §2, §13 Phase 2

- [x] **Create `sessions` table** — `(store_path, session_key)` UNIQUE, JSONB entry — `src/infra/db-setup.ts`
- [x] **Create `messages` table** — `session_id`, `store_path`, `role`, `content JSONB`, `raw TEXT`, `created_at TIMESTAMPTZ` — `src/infra/db-setup.ts`
- [x] **Refactor `src/config/sessions/store.ts`** — Railway mode: `loadSessionStore` returns from cache; `initSessionStoreFromDb()` pre-populates at startup; `saveSessionStoreUnlocked` upserts to DB; `updateSessionStore` reads from DB inside lock
- [x] **Refactor `src/config/sessions/session-file.ts`** — Railway mode: returns `db:<sessionId>` synthetic path, skips filesystem
- [x] **Refactor `src/memory/session-files.ts`** — Railway mode: queries `messages` table for distinct session IDs

---

## Phase 3 — Vector Memory (pgvector) — Partially Done

> Reference: STORAGE.md §3, §13 Phase 3

- [x] **Create pgvector tables** in `ensureDbSchema()`: `chunks_vec`, `embedding_cache` (guarded by `CREATE EXTENSION IF NOT EXISTS vector`)
- [x] **`src/memory/manager-sync-ops.ts` — `ensureWatcher()`** — Railway mode: skip chokidar file watching
- [ ] **Full SQLite → pgvector migration** — deferred as sequencing only; SQLite-on-volume is temporary and not the target end state

---

## Phase 4 — Credentials (PostgreSQL) — Partially Done

> Reference: STORAGE.md §4, §13 Phase 4

- [x] **Create `oauth_tokens` table** in `ensureDbSchema()`
- [x] **Create `auth_profiles` table** in `ensureDbSchema()`
- [x] **`src/agents/auth-profiles/store.ts`** — Railway mode: `loadAuthProfileStoreForAgent` returns empty store; `saveAuthProfileStore` no-ops; `updateAuthProfileStoreWithLock` skips file lock
- [x] **`src/agents/auth-profiles/paths.ts`** — `ensureAuthStoreFile` no-ops in Railway mode
- [ ] Full PostgreSQL credential storage (read/write profiles from DB) — deferred; env vars provide credentials in Railway

---

## Phase 5 — Media Cache (In-Memory) — Partially Done

> Reference: STORAGE.md §6, §13 Phase 5

- [x] **`src/media/store.ts`** — Railway mode: `resolveMediaDir()` returns `/tmp/llamaclaw-media` (ephemeral, fits 2-min TTL); `ensureMediaDir()` skips restrictive `0o700` mode
- [ ] Full in-memory `Map<key, Buffer>` with per-entry TTL — deferred as sequencing only; `/tmp` bridge remains temporary

---

## Phase 6 — Logging (Stdout Only) — Partially Done

> Reference: STORAGE.md §5, §13 Phase 6

- [x] **`src/logging/logger.ts`** — Railway mode: `buildLogger()` attaches stdout JSON transport only; skips `fs.mkdirSync` + file append transport
- [ ] Remove rolling file / pruning config — deferred as sequencing only; end state remains stdout-only logging

---

## Phase 7 — Remove Local-Only Code — Partially Done

> Reference: STORAGE.md §13 Phase 7

- [x] **mDNS / Bonjour** — `isDisabledByEnv()` in `src/infra/bonjour.ts` returns true in Railway mode (`isDbAvailable()`)
- [x] **Gateway lock** — `acquireGatewayLock()` returns null in Railway mode (Phase 1.1)
- [ ] Remove launchd / systemd code — deferred as sequencing only; local daemon management is not part of target architecture
- [ ] Remove `LLAMACLAW_LAUNCHD_LABEL`, `LLAMACLAW_SYSTEMD_UNIT` env var handling — deferred

---

## Railway Env Var Reference (Complete)

| Variable                     | Value                                    | Phase   | Status    |
| ---------------------------- | ---------------------------------------- | ------- | --------- |
| `DATABASE_URL`               | Set by Railway PostgreSQL service        | Phase 0 | ✅        |
| `LLAMACLAW_GATEWAY_TOKEN`    | Random secret                            | Phase 0 | ✅        |
| `LLAMACLAW_DISABLE_BONJOUR`  | `true`                                   | Phase 0 | ✅        |
| `NODRAMALLAMA_URL`           | `http://nodramallama.railway.internal`   | Phase 0 | ✅        |
| `TELEGRAM_BOT_TOKEN`         | Bot token from BotFather                 | Phase 1 | ⬜        |
| `TELEGRAM_WEBHOOK_SECRET`    | `openssl rand -hex 32`                   | Phase 1 | ⬜        |
| `LLAMACLAW_WEBHOOK_BASE_URL` | `https://<service>.up.railway.app`       | Phase 1 | ⬜        |
| `LLAMACLAW_STATE_DIR`        | `/data/llamaclaw` (Railway Volume mount) | Phase 1 | ⬜        |
| `ANTHROPIC_API_KEY`          | Anthropic key (or use NODRAMALLAMA_URL)  | Phase 1 | ⬜ verify |

---

## Key Files Quick Reference

| File                                  | Purpose                                            | Phase |
| ------------------------------------- | -------------------------------------------------- | ----- |
| `src/infra/db.ts`                     | PostgreSQL pool                                    | 1 ✅  |
| `src/infra/db-setup.ts`               | Schema migrations (add tables here for each phase) | 1 ✅  |
| `src/config/db-config.ts`             | Config load/save from DB, Railway defaults         | 1 ✅  |
| `src/config/paths.ts`                 | Path resolution — needs Railway guards             | 1 🔧  |
| `src/gateway/server.impl.ts`          | Gateway startup wiring                             | 1 ✅  |
| `src/gateway/server-http.ts`          | HTTP pipeline stages                               | 1 ✅  |
| `src/telegram/http-handler.ts`        | Telegram webhook handler                           | 1 ✅  |
| `src/telegram/monitor.ts`             | Bot init + webhook registration                    | 1 ✅  |
| `extensions/telegram/src/channel.ts`  | Channel plugin startAccount                        | 1 ✅  |
| `src/gateway/api/channels.ts`         | Channel config REST API                            | 1 ✅  |
| `src/gateway/api/whatsapp.ts`         | WhatsApp QR/connect/disconnect API                 | 1 ✅  |
| `src/web/auth-store.ts`               | WhatsApp auth dir resolution                       | 1 ✅  |
| `src/config/sessions/store.ts`        | Session metadata store                             | 2 ⬜  |
| `src/config/sessions/session-file.ts` | Session transcript I/O                             | 2 ⬜  |
| `src/memory/manager.ts`               | Vector memory index                                | 3 ⬜  |
| `src/gateway/credentials.ts`          | OAuth token storage                                | 4 ⬜  |
| `src/agents/auth-profiles/`           | API key pool + cooldown                            | 4 ⬜  |
| `src/agents/cli-credentials.ts`       | **Delete** — CLI cred forwarding                   | 4 ⬜  |
| `src/media/store.ts`                  | Media cache                                        | 5 ⬜  |
| `src/logging/logger.ts`               | Log transport                                      | 6 ⬜  |
