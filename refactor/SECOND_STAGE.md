# SECOND_STAGE Checklist (Code-Verified)

## Verified Status Matrix (2026-03-06)

| Phase                                                       | Status         | Verification                                                                                     |
| ----------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------ |
| Phase 1 — Baseline Drift and Repo Health                    | ✅ Completed   | `pnpm tsgo` + `pnpm check` both pass; stale refactor docs reconciled                             |
| Phase 2 — Railway-Only Config and Path Semantics            | ✅ Completed   | Railway path/config guardrails implemented + tests added                                         |
| Phase 3 — Session Store and Transcript PostgreSQL Migration | ✅ Completed   | DB transcript append/read/compact/delete wired; startup cache init wired; static tests passed    |
| Phase 4 — Vector Memory PostgreSQL Migration                | ✅ Completed   | Railway memory manager now uses PostgreSQL (`chunks_vec`/`chunks_fts`/`memory_files`) + pg tests |
| Phase 5 — Credentials PostgreSQL Migration                  | ✅ Completed   | Encrypted `auth_profiles`/`oauth_tokens` DB read-write wired + Railway credential tests added    |
| Phase 6 — Media and Logging Cloud End-State                 | ✅ Completed   | Railway media uses in-memory TTL cache + Railway logging is stdout-only with dedicated tests     |
| Phase 7 — Remove Local-Only Runtime Surface                 | ⏳ In progress | Some guards exist; full local-runtime surface removal incomplete                                 |
| Phase 8 — Cloud Ops Validation (Manual)                     | ⬜ Not started | Requires Railway deployment validation                                                           |
| Phase 9 — NoDramaLlama Contract Validation                  | ⬜ Not started | Requires deployed runtime validation                                                             |

## Phase 1 — Baseline Drift and Repo Health (P0)

- [x] Fix syntax errors in `src/infra/update-runner.test.ts`.
- [x] Make `pnpm tsgo` pass.
- [x] Make `pnpm check` pass, or document remaining blocker(s) in this file with owner + date.
- [x] Reconcile stale statuses in `refactor/FIRST_STAGE.md`.
- [x] Reconcile stale statuses in `refactor/IMPLEMENTATION_CHECKLIST.md`.
- [x] Reconcile stale statuses in `refactor/STORAGE.md`.
- [x] Reconcile stale statuses in `refactor/REBRAND_LLAMACLAW.md`.
- [x] Add a verified status matrix at the top of this file.

## Phase 2 — Railway-Only Config and Path Semantics (P0)

- [x] Update `src/config/paths.ts` so `resolveConfigPath()` throws in Railway mode.
- [x] Update `src/config/paths.ts` so `resolveOAuthDir()` throws in Railway mode.
- [x] In Railway mode, ignore `LLAMACLAW_CONFIG_PATH`.
- [x] In Railway mode, ignore `LLAMACLAW_HOME`.
- [x] In Railway mode, ignore `LLAMACLAW_OAUTH_DIR`.
- [x] Keep `LLAMACLAW_STATE_DIR` as the only Railway path override.
- [x] Update `src/config/io.ts` so Railway `loadConfig()` cannot silently fall back to filesystem config loading.
- [x] Add/adjust tests for Railway path and config-loading guardrails.

## Phase 3 — Session Store and Transcript PostgreSQL Migration (P0)

- [x] Implement runtime `INSERT` path for transcript messages into `messages` table.
- [x] Implement runtime read path for transcript messages from `messages` table.
- [x] Refactor `src/config/sessions/transcript.ts` to use DB transcript storage in Railway mode.
- [x] Stop filesystem transcript writes in Railway mode.
- [x] Wire `initSessionStoreFromDb()` into gateway startup in `src/gateway/server.impl.ts`.
- [x] Replace synthetic `db:<sessionId>` transcript path assumptions with a canonical DB transcript reference strategy.
- [x] Refactor `src/gateway/session-utils.fs.ts` and related session/chat server methods for DB transcript reads in Railway mode.
- [x] Update session/chat tests to validate DB transcript lifecycle (append/read/compact/delete) in Railway mode.

Verification note: local runtime/integration gateway tests were intentionally not used per `refactor/NEVER_LOCAL.md`; runtime validation remains Phase 8 cloud checks.

## Phase 4 — Vector Memory PostgreSQL Migration (P1)

- [x] Add `chunks_fts` schema creation in `src/infra/db-setup.ts`.
- [x] Implement PostgreSQL/pgvector memory index operations for Railway mode.
- [x] Implement PostgreSQL FTS query path for Railway mode.
- [x] Remove Railway runtime dependence on `node:sqlite` memory index paths.
- [x] Remove Railway runtime dependence on `sqlite-vec` memory index paths.
- [x] Remove Railway runtime dependence on chokidar-based memory file watchers.
- [x] Keep event-driven reindex triggers (session events + explicit sync triggers) for Railway mode.
- [x] Update memory tests for PostgreSQL backend behavior in Railway mode.

## Phase 5 — Credentials PostgreSQL Migration (P1)

- [x] Implement encrypted read/write for `oauth_tokens`.
- [x] Implement encrypted read/write for `auth_profiles`.
- [x] Refactor Railway branch in `src/agents/auth-profiles/store.ts` to load and persist DB-backed state.
- [x] Refactor `src/gateway/credentials.ts` to prefer cloud-safe env/DB credential model in Railway mode.
- [x] Remove Railway runtime path that depends on local CLI credential forwarding.
- [x] Remove or hard-disable `src/agents/cli-credentials.ts` for Railway mode.
- [x] Add credential migration tests (rotation/cooldown persistence across restart).

## Phase 6 — Media and Logging Cloud End-State (P1/P2)

- [x] Replace Railway media file cache with in-memory `Map<key, Buffer>` + TTL cleanup.
- [x] Remove Railway media path dependence on `/tmp` file persistence semantics.
- [x] Remove Railway media file permission/disk-mode logic.
- [x] Move Railway logging to stdout-only structured transport.
- [x] Remove active Railway dependence on rolling log file behavior.
- [x] Remove or deprecate file-oriented logging config fields that are not supported for Railway runtime.
- [x] Add tests for in-memory media TTL eviction.
- [x] Add tests for stdout-only Railway logging behavior.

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
