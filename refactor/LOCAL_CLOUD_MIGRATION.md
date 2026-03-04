# Local-to-Cloud Migration Plan (Vercel UI + Railway Gateway)

## Scope

Target architecture:

- Frontend Control UI hosted on Vercel
- Gateway/backend hosted on Railway
- Optional secondary Railway service for LLM endpoints/models
- No local gateway dependency

---

## Verified Findings

1. **UI defaults to same-origin WebSocket unless overridden**
   - Evidence: `ui/src/ui/storage.ts:23-37`
   - Impact: On Vercel, default `gatewayUrl` points to the Vercel host, not Railway.
   - Resulting symptom: UI shows disconnected/no snapshot until `gatewayUrl` is explicitly set to Railway.

2. **Cloud/non-loopback gateway startup enforces auth + browser-origin allowlist**
   - Evidence: `src/gateway/server-runtime-config.ts:140-153`
   - Impact:
     - Non-loopback bind requires shared auth (`token` or `password`) unless using `trusted-proxy`.
     - Non-loopback Control UI requires allowed origins unless dangerous host-header fallback is enabled.

3. **WebSocket handshake hard-rejects disallowed origins**
   - Evidence: `src/gateway/server/ws-connection/message-handler.ts:501-517`
   - Impact: If Vercel origin is missing from allowlist, handshake fails with `origin not allowed`.

4. **Config editor/schema access depends on scope level**
   - Evidence: `src/gateway/method-scopes.ts:79`, `src/gateway/method-scopes.ts:128`
   - Impact:
     - `channels.status` is read-scope.
     - `config.*` methods are admin-scoped.
   - Resulting symptom: Channels may partially work while config/schema surfaces show unavailable behavior.

5. **Auth env var naming is mixed across docs/runtime**
   - Evidence:
     - Runtime auth resolution: `src/gateway/auth.ts:246-251`
     - Primary token env key: `src/gateway/credentials.ts:39-46`
     - Railway docs still show `OPENCLAW_GATEWAY_TOKEN`: `docs/install/railway.mdx:62`
   - Impact: Cloud deployments should prefer `LLAMACLAW_GATEWAY_*` env vars to avoid ambiguity.

6. **Control UI treats token/password differently**
   - Evidence:
     - Token persists in UI settings: `ui/src/ui/storage.ts:35-37`
     - Password URL param is explicitly stripped and not imported: `ui/src/ui/app-settings.ts:113-117`
   - Impact:
     - Token-based auth can be persisted in browser localStorage.
     - Password-based auth is intentionally not URL-imported and should be treated as ephemeral session input.

7. **Multi-provider / multi-model cloud LLM setup is supported**
   - Evidence:
     - Provider schema supports multiple providers/models: `src/config/types.models.ts:50-73`
     - Onboarding supports custom endpoint IDs: `docs/start/onboarding-overview.md:42-49`
   - Impact: Secondary Railway LLM service with two models fits current design.

---

## Recommended Auth Model for This Design

For a password-protected cloud deployment:

- Use `gateway.auth.mode = "password"` on the Railway gateway.
- Set `LLAMACLAW_GATEWAY_PASSWORD` as a Railway secret.
- Keep browser-origin allowlist strict (`LLAMACLAW_CONTROL_UI_ORIGINS` and/or `OPENCLAW_CONTROL_UI_ORIGINS`).
- Keep HTTPS end-to-end (`wss://` from Vercel UI to Railway gateway).

Do **not** rely on insecure or bypass flags in normal operation:

- `gateway.controlUi.dangerouslyDisableDeviceAuth`
- `gateway.controlUi.dangerouslyAllowHostHeaderOriginFallback`

---

## Cloud Migration Checklist

### A) Railway Gateway Service (required)

- [ ] Set `PORT=8080`
- [ ] Set `LLAMACLAW_GATEWAY_PASSWORD=<strong-random-secret>`
- [ ] Set Control UI origin allowlist (preferred): `LLAMACLAW_CONTROL_UI_ORIGINS=https://<vercel-domain>`
- [ ] (Compatibility accepted) `OPENCLAW_CONTROL_UI_ORIGINS` may also be used; keep only one source-of-truth variable
- [ ] Confirm Railway public networking uses HTTP proxy and supports WebSocket upgrades
- [ ] Attach persistent volume for state/workspace
- [ ] Ensure no local-only assumptions remain in startup config

### B) Gateway Config Policy

- [ ] Ensure `gateway.auth.mode` is `password`
- [ ] Ensure `gateway.controlUi.allowedOrigins` (or origin env var) includes all active Vercel domains (prod/preview if needed)
- [ ] Keep dangerous fallback flags disabled
- [ ] Keep secure-context expectations intact (no HTTP-origin control UI in production)

### C) Vercel Control UI Wiring

- [ ] Set Control UI `gatewayUrl` to Railway endpoint (`wss://<railway-domain>`) instead of default same-origin
- [ ] Verify connect flow uses password auth input
- [ ] Verify first connect succeeds and remains connected after refresh/navigation
- [ ] Verify UI is not accidentally connecting to Vercel-origin WS

### D) Pairing + Scope Validation

- [ ] Complete required device pairing flow for the browser client
- [ ] Confirm operator/admin access is granted after pairing
- [ ] Verify `config.get` and `config.schema` succeed
- [ ] Verify Channels tab no longer falls back to schema-unavailable behavior due auth/scope issues

### E) Secondary Railway LLM Service (2-model setup)

- [ ] Register the secondary service as a custom model provider (`models.providers.<id>`)
- [ ] Add both models in provider config
- [ ] Set agent default model primary + fallback list
- [ ] Validate runtime failover path between model A and model B

### F) End-to-End Validation Sequence

1. [ ] Gateway process healthy on Railway
2. [ ] Vercel UI connects to `wss://<railway-domain>`
3. [ ] Auth handshake passes (password)
4. [ ] Origin check passes
5. [ ] `channels.status` returns snapshot (not `No snapshot yet`)
6. [ ] `config.schema` loads for admin-capable session
7. [ ] One live model call succeeds on primary model
8. [ ] Forced fallback succeeds on secondary model

### G) Security Hygiene

- [ ] Rotate gateway password after initial migration testing
- [ ] Keep secrets only in Railway environment variables (not committed config)
- [ ] Separate gateway auth secrets from any webhook/setup secrets
- [ ] Add alerting/log checks for repeated unauthorized/origin-mismatch failures

---

## Symptom-to-Cause Quick Map

- **“Not connected to gateway”**
  - Likely cause: `gatewayUrl` still points to Vercel default host.
- **“origin not allowed” / connect close 1008**
  - Likely cause: missing Vercel domain in Control UI allowed origins.
- **“Schema unavailable. Use Raw.”**
  - Likely cause: missing admin scope/pairing or config RPC not authorized.
- **“No snapshot yet.”**
  - Likely cause: disconnected WS, failed auth, or failed origin handshake before channel probe.
