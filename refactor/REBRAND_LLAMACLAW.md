# LlamaClaw Rebrand Checklist

Fork of OpenClaw → rebranded to **LlamaClaw**.
GitHub: https://github.com/KingRaver/LlamaClaw
Domain: TBD (skip URL changes until confirmed)

Legend: ✅ complete · ⬜ pending · 🔒 deferred (requires coordination — domain/npm package rename) · 🚧 in progress

---

## Phase 1 — Critical: Package Identity & CLI ✅

- [x] `package.json` root: `name` → `llamaclaw`
- [x] `package.json` root: `bin` key `openclaw` → `llamaclaw`, value `openclaw.mjs` → `llamaclaw.mjs`
- [x] `package.json` root: `files` entry `openclaw.mjs` → `llamaclaw.mjs`
- [x] `package.json` root: `exports["./cli-entry"]` → `./llamaclaw.mjs`
- [x] `package.json` root: script keys `openclaw` → `llamaclaw`, `openclaw:rpc` → `llamaclaw:rpc`
- [x] `package.json` root: `homepage`, `bugs.url`, `repository.url` → `KingRaver/LlamaClaw`
- [x] `openclaw.mjs` renamed → `llamaclaw.mjs`, internal error string updated
- [x] `tsconfig.json`: 3 path aliases `openclaw/plugin-sdk` → `llamaclaw/plugin-sdk`
- [x] `vitest.config.ts`: 2 resolve aliases `openclaw/plugin-sdk` → `llamaclaw/plugin-sdk`
- [x] 352 `.ts` source files: `from "openclaw/plugin-sdk"` → `from "llamaclaw/plugin-sdk"`
- [x] 33 extension `package.json` files: `@openclaw/*` → `@llamaclaw/*` (46 occurrences)
- [x] Extension `package.json` manifest key: `"openclaw": {}` → `"llamaclaw": {}`
- [x] 38 `openclaw.plugin.json` → `llamaclaw.plugin.json` (physical rename)
- [x] `src/compat/legacy-names.ts`: `PROJECT_NAME="llamaclaw"`, `LEGACY_PROJECT_NAMES=["openclaw"]`, `LEGACY_PLUGIN_MANIFEST_FILENAMES=["openclaw.plugin.json"]`
- [x] `src/plugins/manifest.ts`: `PLUGIN_MANIFEST_FILENAME="llamaclaw.plugin.json"`, legacy filenames included
- [x] `src/infra/openclaw-root.ts`: `CORE_PACKAGE_NAMES` includes both `llamaclaw` + `openclaw`
- [x] `packages/clawdbot`: dependency `openclaw` → `llamaclaw`, description + postinstall message updated
- [x] `packages/moltbot`, `extensions/googlechat`, `extensions/memory-core`: dependency `openclaw` → `llamaclaw`

---

## Phase 2 — High: User-Facing Surfaces ✅

### Docs & Config

- [x] `README.md`: `🦙 LlamaClaw` heading, product name, `llamaclaw` CLI commands, `KingRaver/LlamaClaw` GitHub URLs, npm install command
- [x] `VISION.md`: product name throughout, history line extended `→ OpenClaw → LlamaClaw`
- [x] `AGENTS.md` (= `CLAUDE.md` symlink): repo URL, product name, CLI command references
- [x] `.env.example`: heading comment updated
- [x] `render.yaml`: service name → `llamaclaw`, disk name → `llamaclaw-data`
- [x] `Dockerfile`, `Dockerfile.sandbox*`: image labels, GitHub source URL

### `package.json` Scripts

- [x] `android:run`: `ai.openclaw.android` → `ai.llamaclaw.android`
- [x] `ios:build`, `ios:open`, `ios:run`: `OpenClaw.xcodeproj` → `LlamaClaw.xcodeproj`, scheme `OpenClaw` → `LlamaClaw`, launch bundle `ai.openclaw.ios` → `ai.llamaclaw.ios`
- [x] `mac:open`: `dist/OpenClaw.app` → `dist/LlamaClaw.app`

### UI Source (`ui/src/`)

- [x] CLI command strings in HTML views: `openclaw security audit`, `openclaw devices *`, `openclaw dashboard`, `openclaw doctor`
- [x] i18n locale strings (en, zh-TW, zh-CN, pt-BR, de): CLI command references
- [x] Export filenames: `openclaw-usage-*` → `llamaclaw-usage-*`, `openclaw-logs-` → `llamaclaw-logs-`
- [x] `clientName`: `"openclaw-control-ui"` → `"llamaclaw-control-ui"`
- [x] Skill source identifiers (must match backend): `"openclaw-bundled"`, `"openclaw-managed"`, `"openclaw-workspace"`, `"openclaw-extra"` → `llamaclaw-*` in both `ui/src/` and `src/`

### Apps

- [x] `apps/ios/project.yml`: app name → `LlamaClaw`, `bundleIdPrefix: ai.llamaclaw`, all target names renamed, URL scheme → `llamaclaw`, Bonjour → `_llamaclaw-gw._tcp`, all display names and usage descriptions
- [x] `apps/ios/Signing.xcconfig`: variable names → `LLAMACLAW_*`, bundle ID values → `ai.llamaclaw.ios`
- [x] `apps/ios/Sources/Info.plist`: bundle URL name, URL scheme, Bonjour service, display name, usage descriptions
- [x] `apps/android/app/build.gradle.kts`: `namespace`, `applicationId` → `ai.llamaclaw.android`, APK output filename
- [x] `apps/macos/Sources/OpenClaw/Resources/Info.plist`: bundle ID → `ai.llamaclaw.mac`, URL scheme → `llamaclaw`, display name, usage descriptions, custom plist keys

### Source Constants

- [x] `src/compat/legacy-names.ts`: `MACOS_APP_SOURCES_DIR` → `"apps/macos/Sources/LlamaClaw"`, old path added to `LEGACY_MACOS_APP_SOURCES_DIRS`

---

## Phase 3 — Medium: Documentation & CI ✅

### Docs (`docs/**`)

- [x] All `docs/**/*.md` / `.mdx`: product name `OpenClaw` → `LlamaClaw`, CLI command `openclaw` → `llamaclaw`
- [ ] Domain URLs `openclaw.ai` / `docs.openclaw.ai` → `llamaclaw.ai` / `docs.llamaclaw.ai` _(blocked: domain TBD)_
- [ ] `docs/zh-CN/**`: regenerate via i18n pipeline after English docs updated

### CI / GitHub

- [x] `.github/workflows/*.yml`: service names, Docker image names, CLI binary name (OPENCLAW*TEST*\* env refs deferred to Phase 4)
- [x] `.github/labeler.yml`: no `openclaw`-prefixed patterns found (no changes needed)

### Changelog & Contributing

- [x] `CHANGELOG.md`: header only — domain URL blocked (TBD); historical entries preserved as-is
- [x] `SECURITY.md`: product name, GitHub repo links, Docker example
- [x] `CONTRIBUTING.md`: product name, repo clone URL, GitHub discussions/issues links

### Scripts & Infra

- [x] `scripts/`: product name, CLI commands, `.mjs` entry, `dist/LlamaClaw.app`, bundle IDs, Sparkle URLs (Swift binary refs preserved for Phase 4)
- [x] `scripts/generate-host-env-security-policy-swift.mjs`: output target path updated to `apps/macos/Sources/LlamaClaw/HostEnvSecurityPolicy.generated.swift`
- [x] `fly.toml` / `fly.private.toml`: app name → `llamaclaw`, volume → `llamaclaw_data` (OPENCLAW\_\* env vars deferred to Phase 4)
- [x] `appcast.xml`: product name, GitHub repo URLs
- [ ] `render.yaml`: `OPENCLAW_STATE_DIR`, `OPENCLAW_WORKSPACE_DIR`, `OPENCLAW_GATEWAY_TOKEN` env var keys _(blocked: Phase 4 env var rename)_

---

## Phase 4 — Lower: Internal & Legacy ✅

> These require coordinated source changes + migration logic. Do not change in isolation.

### Swift / Xcode App (requires build validation on Mac)

- [x] Rename `apps/macos/Sources/OpenClaw/` directory → `LlamaClaw/` (update `Package.swift`)
- [x] Rename other macOS source dirs: `OpenClawDiscovery`, `OpenClawIPC`, `OpenClawMacCLI`, `OpenClawProtocol` → `LlamaClaw*`
- [x] `apps/macos/Package.swift`: module names, local package references
- [x] Swift `import OpenClawProtocol`, `import OpenClawIPC`, `import OpenClawKit` → `LlamaClaw*` throughout `apps/`
- [x] `apps/ios/project.yml`: remaining `OpenClawKit`, `OpenClawChatUI`, `OpenClawProtocol` package product refs (depend on `OpenClawKit` Swift package rename); `OPENCLAW_*` Signing.xcconfig var refs → `LLAMACLAW_*`
- [x] `apps/shared/OpenClawKit/` → `LlamaClawKit/`: rename package dir + subdirs, update `Package.swift`, all Swift source files
- [x] `format:swift` script path: `apps/shared/OpenClawKit/Sources` → `apps/shared/LlamaClawKit/Sources`
- [x] `apps/ios/` + `apps/android/`: all Swift/Kotlin sources, fastlane, xcconfigs, xcfilelists, Java package dirs
- [x] `apps/macos/` Swift sources: all type names, constants, logger subsystems, URL scheme, storage keys, shell scripts in strings
- [ ] `src/compat/legacy-names.ts`: remaining `LEGACY_CANVAS_HANDLER_NAMES` if needed _(deferred — canvas A2UI bridge globals tied to bootstrap.js npm package)_

### Config State Dir & Env Vars (requires migration in source)

Compatibility fallbacks listed in this section are legacy-name readers only. They are not deployment-mode fallbacks and do not imply local runtime support.

- [x] `~/.openclaw/` state dir → `~/.llamaclaw/` — `src/config/paths.ts`: NEW_STATE_DIRNAME=`.llamaclaw`, `.openclaw` added to LEGACY_STATE_DIRNAMES; migration: new dir checked first, falls back to existing legacy dir
- [x] `openclaw.json` config filename → `llamaclaw.json` — CONFIG_FILENAME=`llamaclaw.json`, `openclaw.json` added to LEGACY_CONFIG_FILENAMES; all legacy filenames remain readable
- [x] `OPENCLAW_*` env var prefix → `LLAMACLAW_*` throughout `src/` — bulk rename of 375+ files; critical paths (`paths.ts`, `home-dir.ts`, `gateway/credentials.ts`, `utils.ts`, etc.) use `LLAMACLAW_X || OPENCLAW_X || CLAWDBOT_X` fallback chain
- [x] `src/compat/legacy-names.ts`: added `STATE_DIRNAME`, `LEGACY_STATE_DIRNAMES`, `CONFIG_FILENAME`, `LEGACY_CONFIG_FILENAMES` constants
- [x] `src/infra/home-dir.ts`: `LLAMACLAW_HOME ?? OPENCLAW_HOME` fallback
- [x] `.env.example`: all `OPENCLAW_*` var names and `~/.openclaw/` paths → `LLAMACLAW_*` / `~/.llamaclaw/`
- [x] `fly.toml` / `fly.private.toml`: `OPENCLAW_PREFER_PNPM`, `OPENCLAW_STATE_DIR` → `LLAMACLAW_*`
- [x] `render.yaml`: `OPENCLAW_STATE_DIR`, `OPENCLAW_WORKSPACE_DIR`, `OPENCLAW_GATEWAY_TOKEN` → `LLAMACLAW_*`; state dir value `/data/.openclaw` → `/data/.llamaclaw`

### Web UI Internal Names (requires backend + frontend in sync)

- [x] `@customElement("openclaw-app")` → `"llamaclaw-app"` — `ui/src/ui/app.ts`, `ui/index.html`, `ui/src/ui/test-helpers/app-mount.ts`, `ui/src/styles/base.css`
- [x] `window.__OPENCLAW_CONTROL_UI_BASE_PATH__` → `__LLAMACLAW_CONTROL_UI_BASE_PATH__` — `ui/src/ui/app.ts`, `ui/src/ui/storage.ts`, `ui/src/ui/app-settings.ts`, test helpers
- [x] `/apps/openclaw` URL path prefix → `/apps/llamaclaw` — test fixtures updated (`navigation.test.ts`, `storage.node.test.ts`, `navigation.browser.test.ts`); backend schema examples updated in `schema.hints.ts`, `schema.help.ts`

### Storage Keys (requires migration logic — old keys must remain readable)

- [x] `"openclaw.control.settings.v1"` → `"llamaclaw.control.settings.v1"` + lazy migration on load (`ui/src/ui/storage.ts`)
- [x] `"openclaw-device-identity-v1"` → `"llamaclaw-device-identity-v1"` + lazy migration (`ui/src/ui/device-identity.ts`)
- [x] `"openclaw.device.auth.v1"` → `"llamaclaw.device.auth.v1"` + lazy migration (`ui/src/ui/device-auth.ts`)
- [x] `"openclaw.control.usage.date-params.v1"` → `"llamaclaw.control.usage.date-params.v1"` + lazy migration (`ui/src/ui/controllers/usage.ts`)
- [x] `"openclaw.i18n.locale"` → `"llamaclaw.i18n.locale"` + lazy migration (`ui/src/i18n/lib/translate.ts`)

### Misc Internal

- [x] `ui/package.json`: `"openclaw-control-ui"` → `"llamaclaw-control-ui"`
- [x] `vitest.config.ts` exclude: `dist/OpenClaw.app` → `dist/LlamaClaw.app`
- [x] `tsconfig.plugin-sdk.dts.json`: audited — no `openclaw` references
- [x] `packages/clawdbot`: kept as compat shim; already forwards to `llamaclaw`
- [x] `packages/moltbot`: description updated to `llamaclaw`; kept as compat shim
- [x] `package.json` scripts: `OPENCLAW_*` env vars → `LLAMACLAW_*`; `format:swift` path updated
- [x] `.github/workflows/ci.yml`: `OPENCLAW_TEST_*` → `LLAMACLAW_TEST_*`
- [x] `scripts/test-parallel.mjs` + `test/`: all `OPENCLAW_TEST_*` and `OPENCLAW_*` env vars → `LLAMACLAW_*`
- [ ] GitHub Actions `OPENCLAW_*` secrets/env (requires repo settings update — out-of-band)

---

## Notes

- **Domain URLs** (`openclaw.ai`, `docs.openclaw.ai`): blocked until new domain is confirmed. ~524 references across 122+ files.
- **External GitHub links** (`github.com/openclaw/nix-openclaw`, etc.): leave as upstream references until equivalent repos exist.
- **Historical CHANGELOG entries**: preserve original issue/PR links — do not rewrite history.
- **Swift package rename** (`OpenClawKit`): highest-risk change; validate with a full Xcode build before committing.
- **`OPENCLAW_*` env vars in Phase 4**: add legacy-read support (read old var name if new one absent) to avoid breaking existing deployments.
