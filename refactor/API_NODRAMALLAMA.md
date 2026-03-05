# NoDramaLlama Integration API: Update Requests from LlamaClaw

## Purpose

This document is a coordination handoff from the LlamaClaw team to the NoDramaLlama team.

It describes:

- The **current runtime contract** LlamaClaw relies on today
- The **invariants** NoDramaLlama should keep stable
- The **updates/changes requested** for production reliability and easier operations

Date: 2026-03-04

---

## 1) Current LlamaClaw Runtime Contract (Implemented)

### Network path

- LlamaClaw backend service calls NoDramaLlama over Railway internal networking.
- Current internal base URL:
  - `http://nodramallama-runtime:11434`
- Frontend/browser does not call NoDramaLlama directly.

### API style

- LlamaClaw uses **native Ollama API** for generation:
  - `POST /api/chat`
- LlamaClaw normalizes provider base URLs to native root and strips `/v1` when present.

### Auth used by LlamaClaw

- LlamaClaw sends:
  - `Authorization: Bearer <OLLAMA_API_KEY>`
- Recommended deployment mapping: set LlamaClaw `OLLAMA_API_KEY` to the same secret value as NoDramaLlama `INTERNAL_LLM_KEY`.

### Streaming expectations

- LlamaClaw expects passthrough streaming behavior from the proxy/runtime (no buffering).
- LlamaClaw handles `tool_calls` from intermediate chunks and final text/reasoning assembly from stream chunks.

---

## 2) Invariants NoDramaLlama Should Keep Stable

Please keep these stable to avoid LlamaClaw runtime regressions:

- Keep `POST /api/chat` available as Ollama-native API.
- Keep bearer auth support via `Authorization: Bearer <key>`.
- Keep liveness endpoint `GET /healthz` for process-level checks.
- Keep stream passthrough behavior (no proxy buffering of model stream).
- Keep model IDs stable across deploys unless explicitly coordinated.
- Keep wrong/missing key response as `401`.

---

## 3) Important Current Limitation (Awareness)

LlamaClaw currently auto-discovers Ollama models via `/api/tags` and `/api/show` **without auth headers**.

Because NoDramaLlama protects these endpoints with key auth, LlamaClaw cloud deployments should use **explicit model configuration** (`models.providers.ollama.models`) rather than implicit discovery.

This is currently handled on the LlamaClaw side via explicit model entries and is not a blocker for production traffic.

---

## 4) Requested NoDramaLlama Updates

### P0 (recommended before production scale)

1. Add model-aware readiness endpoint (`/readyz`).
   - `/healthz` can remain process liveness.
   - `/readyz` should only return success when required models are present and runtime is actually ready to serve inference.
2. Define explicit saturation/backpressure behavior.
   - Return deterministic `429` (or other documented status) under overload.
   - Include retry guidance (`Retry-After`) when possible.
3. Keep warmup/pull behavior explicit in logs.
   - Caller incidents are easier to triage when startup phase is visible and distinguishable from runtime failures.

### P1 (recommended next)

1. Add safe key rotation window.
   - Example: `INTERNAL_LLM_KEY_ACTIVE` + `INTERNAL_LLM_KEY_NEXT`.
   - Accept both during rotation, then retire old key.
2. Add lightweight observability hooks for latency/5xx/restarts.
   - Supports shared alerting between LlamaClaw and NoDramaLlama teams.

### P2 (optional)

1. Add a documented compatibility path for secure model-catalog discovery in internal networks.
   - This is only needed if we want zero-config discovery in LlamaClaw without explicit model lists.

---

## 5) Validation Checklist for Coordinated Deploys

After each NoDramaLlama update, we will validate:

- [ ] `GET /healthz` returns `200`
- [ ] `GET /api/tags` with bearer auth returns `200`
- [ ] `POST /api/chat` with primary model succeeds
- [ ] Invalid key returns `401`
- [ ] Streaming response arrives incrementally (not fully buffered)
- [ ] Fallback model can be called successfully when primary is unavailable

---

## 6) Example Probe Commands (Railway Internal)

Health:

```bash
curl -fsS http://nodramallama-runtime:11434/healthz
```

Tags (auth):

```bash
curl -fsS \
  -H "Authorization: Bearer ${INTERNAL_LLM_KEY}" \
  http://nodramallama-runtime:11434/api/tags
```

Chat:

```bash
curl -fsS \
  -H "Authorization: Bearer ${INTERNAL_LLM_KEY}" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "qwen2.5-coder:14b-instruct-q4_K_M",
    "stream": false,
    "messages": [
      {"role": "user", "content": "Reply with exactly: ok"}
    ]
  }' \
  http://nodramallama-runtime:11434/api/chat
```

---

## 7) Ownership and Change Communication

When NoDramaLlama plans a change to auth behavior, readiness semantics, endpoint paths, or streaming behavior:

- Notify LlamaClaw maintainers before rollout.
- Include effective date/time and rollout order.
- Include rollback steps and new validation commands.

This keeps integration outages avoidable and short.

---

## 8) Railway Verification Findings (2026-03-04)

These findings are from live backend-to-backend probes run over Railway internal networking (from `LlamaClaw` service to `NoDramaLlama` service).

### Reachability

- `http://nodramallama-runtime:11434` did not resolve from `LlamaClaw`.
- `http://nodramallama:8080` resolved and served API responses.
- `http://nodramallama.railway.internal:8080` also resolved and served API responses.

### Probe results on active internal route (`nodramallama:8080`)

- `GET /api/tags` with bearer key: `200`
- `POST /api/chat` with bearer key: `200` (response included assistant content)
- `GET /api/tags` with wrong key: `200` (expected `401`)
- `POST /api/chat` with wrong key: `200` (expected `401`)

### Interpretation

- Service-to-service connectivity is working.
- Auth enforcement is currently not active on the internal route being used by LlamaClaw.

### Required follow-up

1. Enforce key validation on the active internal ingress route for NoDramaLlama.
2. Return `401` for missing/invalid keys on protected endpoints (`/api/tags`, `/api/chat`, `/api/generate`, `/api/embeddings`).
3. Re-run the four probes above after the auth gate fix and capture updated statuses in this document.
