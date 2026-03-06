# Phase 1 — Cloud Config + Channel Integration

> Track A: STORAGE Phase 1 (Config & Paths)
> Track B: CHANNELS Phase 1 (Telegram + WhatsApp)
>
> Reference: [STORAGE.md](./STORAGE.md) | [CHANNELS.md](./CHANNELS.md)
>
> Policy alignment: this plan follows `NEVER_LOCAL.md` (cloud-only execution; no local runtime preservation).

---

## Track A — Config & Path Resolution (P0)

### A1 — PostgreSQL dependency

- [x] Add `pg` and `@types/pg` to `package.json` dependencies
- [x] Run `pnpm install`

### A2 — Database connection pool (`src/infra/db.ts`)

- [x] Create `src/infra/db.ts` with lazy `pg.Pool` from `DATABASE_URL`
- [x] Export `isDbAvailable()`, `query()`, `getClient()`, `closeDb()`

### A3 — Schema setup (`src/infra/db-setup.ts`)

- [x] Create `ensureDbSchema()` — idempotent `CREATE TABLE IF NOT EXISTS`
- [x] `config_entries` table: `key TEXT PK`, `value JSONB`, `updated_at`
- [x] `channel_configs` table (schema from CHANNELS.md §9)
- [x] Wire `ensureDbSchema()` into gateway startup (`src/gateway/server.impl.ts`)

### A4 — Cloud config backend (`src/config/io.ts`)

- [x] Add `loadConfigFromDb()` — reads `config_entries`, deep-merges into partial config (`src/config/db-config.ts`)
- [x] Add `updateConfigInDb(patch)` — upserts `config_entries` rows (`src/config/db-config.ts`)
- [x] `loadConfig()` uses DB in Railway mode — via `runtimeConfigSnapshot` set by `buildRailwayConfig()` at gateway startup (`src/config/io.ts:1358`); returns snapshot directly, skips file I/O
- [x] `writeConfigFile()` — checks `isRailwayMode()` at line 1397, calls `updateConfigInDb()` + `setRuntimeConfigSnapshot()`, returns before file write (`src/config/io.ts:1392-1401`)

### A5 — Railway-aware path resolution (`src/config/paths.ts`)

- [x] Add `isRailwayMode()` export — `Boolean(process.env.DATABASE_URL)`
- [x] `resolveStateDir()` in Railway mode: return `LLAMACLAW_STATE_DIR ?? "/data/llamaclaw"` (no home dir scan)
- [x] `resolveConfigPath()` in Railway mode: throw (no config file on Railway)
- [x] `resolveOAuthDir()` in Railway mode: throw (OAuth stored in DB)

### A6 — Block legacy local-only env vars in Railway mode

- [x] `LLAMACLAW_CONFIG_PATH`, `LLAMACLAW_HOME`, `LLAMACLAW_OAUTH_DIR` — ignored in Railway mode by explicit `paths.ts` guardrails (`resolveConfigPath()`/`resolveOAuthDir()` throw; Railway candidate/state logic ignores local-only overrides)
- [x] Keep `LLAMACLAW_STATE_DIR` — required for WhatsApp Baileys sessions on Railway Volume; Railway mode only honors `LLAMACLAW_STATE_DIR` as a path override

---

## Track B — Channel Integration (P0/P1)

### B1 — Telegram webhook HTTP handler (`src/telegram/http-handler.ts`)

- [x] Create `src/telegram/http-handler.ts`
- [x] Export `handleTelegramWebhookRequest(req, res): Promise<boolean>`
- [x] Validates `POST /webhooks/telegram` (returns `false` for any other path/method)
- [x] Validates `x-telegram-bot-api-secret-token` header vs `TELEGRAM_WEBHOOK_SECRET`
- [x] Reads body via `readJsonBodyWithLimit` (1 MB cap)
- [x] Forwards parsed update to active bot via grammy `webhookCallback`
- [x] Export `setActiveTelegramBotForWebhook()` / `getActiveTelegramBotForWebhook()` registry

### B2 — Add telegram-webhook stage to gateway HTTP server

- [x] Import `handleTelegramWebhookRequest` in `src/gateway/server-http.ts`
- [x] Add stage after `"slack"` stage: `{ name: "telegram-webhook", run: () => handleTelegramWebhookRequest(req, res) }`

### B3 — Configure Railway webhook on Telegram channel startup

- [x] Modify `extensions/telegram/src/channel.ts` `startAccount()`
- [x] When `isRailwayMode()`: derive webhook URL from `LLAMACLAW_WEBHOOK_BASE_URL ?? RAILWAY_STATIC_URL` + `/webhooks/telegram`
- [x] Call `bot.api.setWebhook(url, { secret_token: process.env.TELEGRAM_WEBHOOK_SECRET })`
- [x] Call `setActiveTelegramBotForWebhook(bot)` after creation
- [x] Skip standalone webhook server (`startTelegramWebhook()`) in Railway mode
- [ ] **Smoke test**: send `/start` to bot in Telegram → agent replies ✓

### B4 — Channel config API endpoints (`src/gateway/api/channels.ts`)

- [x] Create `src/gateway/api/channels.ts`
- [x] `GET /api/channels` — query `channel_configs`, return list with status
- [x] `GET /api/channels/:id/status` — returns `enabled` flag from `channel_configs` DB row (note: does not call a live channel health probe — returns persisted state only)
- [x] `POST /api/channels/:id/config` — upsert `channel_configs`, trigger channel restart
- [x] `POST /api/channels/telegram/validate` — call `bot.api.getMe()` with supplied token
- [x] Add `channel-api` stage to `src/gateway/server-http.ts`

### B5 — Default agent bindings in Railway mode

- [x] In `loadConfigFromDb()` or `applyRailwayDefaults()`: inject bindings when none exist:
  - `{ match: { channel: "telegram" }, agentId: "main" }`
  - `{ match: { channel: "whatsapp" }, agentId: "main" }`

### B6 — WhatsApp Baileys session path verification

- [x] Confirm auth state dir derives from `resolveStateDir()`: `WA_WEB_AUTH_DIR` = `resolveDefaultWebAuthDir()` → `resolveCredentialsDir()` → `resolveStateDir()` → `$LLAMACLAW_STATE_DIR/credentials/whatsapp/default` (`src/web/auth-store.ts`, not `src/web/inbound.ts`)
- [ ] Set `LLAMACLAW_STATE_DIR=/data/llamaclaw` in Railway env (points to Railway Volume)
- [ ] **Test**: complete deploy; verify Baileys auto-reconnects after Railway restart (no new QR) ✓

### B7 — WhatsApp QR flow endpoints (`src/gateway/api/whatsapp.ts`)

- [x] Create `src/gateway/api/whatsapp.ts`
- [x] `POST /api/channels/whatsapp/connect` — init Baileys socket, begin QR generation
- [x] `GET /api/channels/whatsapp/qr-stream` — SSE stream:
  - Emit `{ event: "qr", data: "<base64>" }` on each QR regeneration
  - Emit `{ event: "paired", data: { phone } }` on `connection: 'open'`; close stream
  - Emit `{ event: "error", data: "logged_out" }` on `DisconnectReason.loggedOut`
- [x] `POST /api/channels/whatsapp/disconnect` — call `sock.logout()`, delete session files, mark disabled in `channel_configs`
- [x] Add `whatsapp-api` stage to `src/gateway/server-http.ts`

---

## Shared Checklist

- [x] `pnpm build` passes with no TypeScript errors
- [x] `pnpm check` passes (lint/format)
- [ ] `GET /api/channels` returns JSON on Railway deploy
- [ ] Telegram `/start` → agent replies end-to-end
- [ ] WhatsApp QR scan → agent replies end-to-end
- [ ] Railway restart → WhatsApp auto-reconnects without re-scan

---

## Phase 3 Status Sync (Matches `SECOND_STAGE.md`)

- [x] Implement runtime `INSERT` path for transcript messages into `messages` table
- [x] Implement runtime read path for transcript messages from `messages` table
- [x] Refactor `src/config/sessions/transcript.ts` to use DB transcript storage in Railway mode
- [x] Stop filesystem transcript writes in Railway mode
- [x] Wire `initSessionStoreFromDb()` into gateway startup in `src/gateway/server.impl.ts`
- [x] Replace synthetic `db:<sessionId>` assumptions with canonical `db:session:<sessionId>` transcript refs
- [x] Refactor `src/gateway/session-utils.fs.ts` and related session/chat server methods for DB transcript reads in Railway mode
- [x] Update session/chat tests for DB transcript lifecycle (append/read/compact/delete) in Railway mode

Verification note: local runtime/integration gateway tests were intentionally not used per `refactor/NEVER_LOCAL.md`; runtime validation remains cloud-only/manual.

---

## Env Vars Required on Railway

| Variable                     | Value                                         |
| ---------------------------- | --------------------------------------------- |
| `DATABASE_URL`               | ✅ Set (Phase 0)                              |
| `LLAMACLAW_GATEWAY_TOKEN`    | ✅ Set (Phase 0)                              |
| `LLAMACLAW_DISABLE_BONJOUR`  | ✅ `true` (Phase 0)                           |
| `NODRAMALLAMA_URL`           | ✅ Set (Phase 0)                              |
| `TELEGRAM_BOT_TOKEN`         | Your bot token from BotFather                 |
| `TELEGRAM_WEBHOOK_SECRET`    | Random secret — `openssl rand -hex 32`        |
| `LLAMACLAW_WEBHOOK_BASE_URL` | `https://<your-service>.up.railway.app`       |
| `LLAMACLAW_STATE_DIR`        | `/data/llamaclaw` (Railway Volume mount path) |
