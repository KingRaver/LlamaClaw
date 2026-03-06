# SECOND_STAGE Checklist (Code-Verified)

## Phase 1 — Baseline Drift and Repo Health (P0)

- [ ] Fix syntax errors in `src/infra/update-runner.test.ts`.
- [ ] Make `pnpm tsgo` pass.
- [ ] Make `pnpm check` pass, or document remaining blocker(s) in this file with owner + date.
- [ ] Reconcile stale statuses in `refactor/FIRST_STAGE.md`.
- [ ] Reconcile stale statuses in `refactor/IMPLEMENTATION_CHECKLIST.md`.
- [ ] Reconcile stale statuses in `refactor/STORAGE.md`.
- [ ] Reconcile stale statuses in `refactor/REBRAND_LLAMACLAW.md`.
- [ ] Add a verified status matrix at the top of this file.

## Phase 2 — Railway-Only Config and Path Semantics (P0)

- [ ] Update `src/config/paths.ts` so `resolveConfigPath()` throws in Railway mode.
- [ ] Update `src/config/paths.ts` so `resolveOAuthDir()` throws in Railway mode.
- [ ] In Railway mode, ignore `LLAMACLAW_CONFIG_PATH`.
- [ ] In Railway mode, ignore `LLAMACLAW_HOME`.
- [ ] In Railway mode, ignore `LLAMACLAW_OAUTH_DIR`.
- [ ] Keep `LLAMACLAW_STATE_DIR` as the only Railway path override.
- [ ] Update `src/config/io.ts` so Railway `loadConfig()` cannot silently fall back to filesystem config loading.
- [ ] Add/adjust tests for Railway path and config-loading guardrails.

## Phase 3 — Session Store and Transcript PostgreSQL Migration (P0)

- [ ] Implement runtime `INSERT` path for transcript messages into `messages` table.
- [ ] Implement runtime read path for transcript messages from `messages` table.
- [ ] Refactor `src/config/sessions/transcript.ts` to use DB transcript storage in Railway mode.
- [ ] Stop filesystem transcript writes in Railway mode.
- [ ] Wire `initSessionStoreFromDb()` into gateway startup in `src/gateway/server.impl.ts`.
- [ ] Replace synthetic `db:<sessionId>` transcript path assumptions with a canonical DB transcript reference strategy.
- [ ] Refactor `src/gateway/session-utils.fs.ts` and related session/chat server methods for DB transcript reads in Railway mode.
- [ ] Update session/chat tests to validate DB transcript lifecycle (append/read/compact/delete) in Railway mode.

## Phase 4 — Vector Memory PostgreSQL Migration (P1)

- [ ] Add `chunks_fts` schema creation in `src/infra/db-setup.ts`.
- [ ] Implement PostgreSQL/pgvector memory index operations for Railway mode.
- [ ] Implement PostgreSQL FTS query path for Railway mode.
- [ ] Remove Railway runtime dependence on `node:sqlite` memory index paths.
- [ ] Remove Railway runtime dependence on `sqlite-vec` memory index paths.
- [ ] Remove Railway runtime dependence on chokidar-based memory file watchers.
- [ ] Keep event-driven reindex triggers (session events + explicit sync triggers) for Railway mode.
- [ ] Update memory tests for PostgreSQL backend behavior in Railway mode.

## Phase 5 — Credentials PostgreSQL Migration (P1)

- [ ] Implement encrypted read/write for `oauth_tokens`.
- [ ] Implement encrypted read/write for `auth_profiles`.
- [ ] Refactor Railway branch in `src/agents/auth-profiles/store.ts` to load and persist DB-backed state.
- [ ] Refactor `src/gateway/credentials.ts` to prefer cloud-safe env/DB credential model in Railway mode.
- [ ] Remove Railway runtime path that depends on local CLI credential forwarding.
- [ ] Remove or hard-disable `src/agents/cli-credentials.ts` for Railway mode.
- [ ] Add credential migration tests (rotation/cooldown persistence across restart).

## Phase 6 — Media and Logging Cloud End-State (P1/P2)

- [ ] Replace Railway media file cache with in-memory `Map<key, Buffer>` + TTL cleanup.
- [ ] Remove Railway media path dependence on `/tmp` file persistence semantics.
- [ ] Remove Railway media file permission/disk-mode logic.
- [ ] Move Railway logging to stdout-only structured transport.
- [ ] Remove active Railway dependence on rolling log file behavior.
- [ ] Remove or deprecate file-oriented logging config fields that are not supported for Railway runtime.
- [ ] Add tests for in-memory media TTL eviction.
- [ ] Add tests for stdout-only Railway logging behavior.

## Phase 7 — Remove Local-Only Runtime Surface (P2)

- [ ] Remove or hard-disable launchd management runtime paths for this fork.
- [ ] Remove or hard-disable systemd management runtime paths for this fork.
- [ ] Remove or hard-disable Bonjour discovery runtime paths for this fork.
- [ ] Remove or hard-disable gateway lock file runtime behavior for this fork.
- [ ] Remove platform-only env var handling that violates `refactor/NEVER_LOCAL.md`.
- [ ] Add regression tests confirming cloud-only runtime behavior.

## Phase 8 — Cloud Ops Validation (Manual, Required)

- [ ] Set `TELEGRAM_BOT_TOKEN` in Railway.
- [ ] Set `TELEGRAM_WEBHOOK_SECRET` in Railway.
- [ ] Set `LLAMACLAW_WEBHOOK_BASE_URL` in Railway.
- [ ] Set `LLAMACLAW_STATE_DIR=/data/llamaclaw` in Railway.
- [ ] Confirm Railway volume mount at `/data`.
- [ ] Configure gateway auth/password and Control UI origin allowlist.
- [ ] Validate `/api/channels` health in deployed Railway environment.
- [ ] Validate Telegram `/start` roundtrip in deployed Railway environment.
- [ ] Validate WhatsApp QR connect + message roundtrip in deployed Railway environment.
- [ ] Validate Railway restart without WhatsApp re-pair.
- [ ] Validate WhatsApp logged-out path shows reconnect UX.
- [ ] Record timestamped evidence for all smoke checks in this file.

## Phase 9 — NoDramaLlama Contract Validation and Next Steps

- [ ] Validate model-aware `/readyz` behavior under model-missing conditions.
- [ ] Validate deterministic overload behavior (`429` + `Retry-After`).
- [ ] Validate warmup/pull lifecycle log observability markers.
- [ ] Validate key-rotation window behavior.
- [ ] Record NoDramaLlama validation evidence in this file.
- [ ] Execute domain migration after domain decision is finalized.
- [ ] Regenerate `docs/zh-CN/**` via i18n pipeline after English docs are finalized.
- [ ] Migrate GitHub Actions secrets/env names out-of-band.
- [ ] Mark all unresolved items as blocked with owner + unblock condition.
