# NEVER LOCAL: Cloud-Only Runtime Policy

## Purpose

This project is **not intended to run locally** on developer laptops/workstations.

OpenClaw (upstream) was built as a local-first system. LlamaClaw is a deliberate refactor away from that model.

This means we are **not preserving local runtime behavior** for parity with OpenClaw.

That includes:

- Production runtime
- Testing runtime
- AI-assisted runtime/debug sessions

The core reason is security and boundary control: we do not want AI agents or runtime services operating against personal/local machines.

## Terminology Clarification

Terms like **"Railway mode"** and **"cloud mode"** are naming shortcuts used in code/docs for the single supported runtime path.

They are **not** evidence of a multi-mode product architecture and do not imply local/cloud parity, feature flags, or alternate supported runtime designs.

For this repository:

- "Railway mode" == canonical cloud runtime behavior.
- "Cloud mode" == canonical cloud runtime behavior.
- There is no supported local runtime mode for execution.

## Non-Negotiable Rules

1. Do not run the LLM (`NoDramaLlama`) locally.
2. Do not run the server/engine/gateway (`LlamaClaw`) locally.
3. Do not run integration, E2E, or runtime tests locally.
4. Do not use local Docker/Podman as a runtime fallback for this stack.
5. Do not expose local host services, filesystems, or secrets to agent-driven workflows.

If a workflow requires runtime execution, it must happen in approved cloud environments only.

Railway is not a fallback and not one option among many. Railway is the target runtime platform for this refactor.

## Approved Runtime Architecture

- **Railway** hosts `NoDramaLlama` (LLM API runtime).
- **Railway** hosts `LlamaClaw` (server/engine/gateway runtime).
- **Vercel** hosts the frontend dashboard/UI.

High-level flow:

1. Dashboard (Vercel) calls `LlamaClaw` APIs.
2. `LlamaClaw` calls `NoDramaLlama` for model inference.
3. Secrets and runtime config remain in cloud secret managers (Railway/Vercel), not local `.env` execution contexts.

## Environment Boundaries

### Production

- Runtime location: Railway + Vercel only.
- Local execution: prohibited.

### Testing

- Runtime/integration testing location: Railway test/staging services and CI environments only.
- Local execution of runtime tests: prohibited.
- Use remote test endpoints and isolated cloud data stores.

### Local Development

Allowed:

- Editing code
- Static analysis
- Documentation updates

Not allowed:

- Starting runtime services
- Running local model inference
- Running local gateway/server processes

## AI Agent Guardrails

AI agents must be limited to code and config changes, not host-level runtime access.

Required guardrails:

- No local process orchestration for model/server runtime.
- No local credentials for production services.
- No local mounts of sensitive directories into runtime containers.
- No direct local machine control paths as part of test automation.

## CI/CD and Deployment Expectations

1. All runtime validation occurs in CI and cloud environments.
2. Every merge deploys to cloud targets (Railway/Vercel), not local runners.
3. Smoke/integration checks must target deployed cloud services.
4. Rollbacks are performed through cloud deployment controls.

## Exception Policy

There are no routine local runtime exceptions.

If an exception is unavoidable, it must be:

- Explicitly approved in writing by maintainers
- Time-boxed
- Performed in an isolated disposable environment (never on personal workstation)
- Followed by credential rotation if any sensitive access occurred

## Implementation Direction

The refactor direction is fixed:

- Keep `NoDramaLlama` fully on Railway.
- Keep `LlamaClaw` fully on Railway.
- Keep the dashboard fully on Vercel.
- Remove/avoid workflows that assume local runtime parity.
- Do not add "local mode" features, compatibility shims, or fallback paths.
- Evaluate design decisions by cloud execution outcomes, not local behavior preservation.

Definition of done for this refactor:

1. Runtime execution is cloud-only.
2. Production and testing both run in cloud environments.
3. Railway is the canonical runtime platform for LLM + engine/gateway services.

This repository should be treated as **cloud-only for execution**.
