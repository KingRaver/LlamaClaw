# Local-to-Cloud Migration Plan (Vercel UI + Railway Gateway)

> Policy alignment: this plan follows `NEVER_LOCAL.md`. Local runtime is out of scope for both production and testing.

## Scope

Target architecture:

- Frontend Control UI hosted on Vercel
- Gateway/backend hosted on Railway
- NoDramaLlama LLM service hosted on Railway (required, not optional)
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
   - Impact: Required Railway NoDramaLlama service with two models fits current design.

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

### E) Railway LLM Service (NoDramaLlama, required; 2-model setup)

- [ ] Register NoDramaLlama as an Ollama-native provider (`models.providers.ollama` recommended)
- [ ] Add both models in provider config
- [ ] Set agent default model primary + fallback list
- [ ] Validate runtime failover path between model A and model B

### E.1) NoDramaLlama (Ollama-native) Mapping

Use this for the required internal NoDramaLlama Ollama runtime at:

- `http://nodramallama-runtime:11434`

Important implementation facts in current LlamaClaw:

- Native Ollama requests use `POST /api/chat` (not OpenAI `/v1/chat/completions`).
- For Ollama runtime calls, LlamaClaw sends bearer auth when an API key is configured:
  - `Authorization: Bearer <apiKey>`
- Ollama base URLs are normalized to native root; `/v1` is stripped if present.

Critical caveat for this integration:

- LlamaClaw Ollama auto-discovery probes `/api/tags` and `/api/show` without auth headers.
- If your runtime protects `/api/tags` with key auth (as NoDramaLlama does), implicit auto-discovery will fail.
- For this deployment, use **explicit** `models.providers.ollama.models` entries (do not rely on implicit discovery).

Recommended LlamaClaw config shape for this deployment:

```json5
{
  models: {
    providers: {
      ollama: {
        baseUrl: "http://nodramallama-runtime:11434",
        api: "ollama",
        apiKey: "OLLAMA_API_KEY",
        models: [
          {
            id: "qwen2.5-coder:14b-instruct-q4_K_M",
            name: "Qwen 2.5 Coder 14B",
            reasoning: false,
            input: ["text"],
            cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
            contextWindow: 128000,
            maxTokens: 8192,
          },
          {
            id: "llama3.1:8b-instruct-q4_K_M",
            name: "Llama 3.1 8B",
            reasoning: false,
            input: ["text"],
            cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
            contextWindow: 128000,
            maxTokens: 8192,
          },
        ],
      },
    },
  },
  agents: {
    defaults: {
      model: {
        primary: "ollama/qwen2.5-coder:14b-instruct-q4_K_M",
        fallbacks: ["ollama/llama3.1:8b-instruct-q4_K_M"],
      },
    },
  },
}
```

Deployment secrets/env mapping:

- Set `OLLAMA_API_KEY=<INTERNAL_LLM_KEY>` in Railway/Vercel managed env for LlamaClaw.
- Keep `INTERNAL_LLM_KEY` on NoDramaLlama runtime set to the same value.
- Do not expose this key in browser clients; backend-only usage.

Validation checklist for this wiring:

- [ ] `curl -H "Authorization: Bearer ${OLLAMA_API_KEY}" http://nodramallama-runtime:11434/api/tags` returns `200`
- [ ] LlamaClaw primary model call succeeds through `ollama/qwen2.5-coder:14b-instruct-q4_K_M`
- [ ] Fallback model executes when primary is forced unavailable
- [ ] Wrong key returns `401` from NoDramaLlama
- [ ] No browser-direct calls to `nodramallama-runtime`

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
