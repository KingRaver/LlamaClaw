# LlamaClaw Rebrand Checklist

Fork of OpenClaw → rebranded to **LlamaClaw**.
GitHub: https://github.com/KingRaver/LlamaClaw
Domain: TBD (skip URL changes until confirmed)

Legend: ✅ complete · ⬜ pending · 🔒 deferred (Phase 4 — requires migration logic)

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
- [ ] Domain URLs `openclaw.ai` / `docs.openclaw.ai` → `llamaclaw.ai` / `docs.llamaclaw.ai` *(blocked: domain TBD)*
- [ ] `docs/zh-CN/**`: regenerate via i18n pipeline after English docs updated

### CI / GitHub
- [x] `.github/workflows/*.yml`: service names, Docker image names, CLI binary name (OPENCLAW_TEST_* env refs deferred to Phase 4)
- [x] `.github/labeler.yml`: no `openclaw`-prefixed patterns found (no changes needed)

### Changelog & Contributing
- [x] `CHANGELOG.md`: header only — domain URL blocked (TBD); historical entries preserved as-is
- [x] `SECURITY.md`: product name, GitHub repo links, Docker example
- [x] `CONTRIBUTING.md`: product name, repo clone URL, GitHub discussions/issues links

### Scripts & Infra
- [x] `scripts/`: product name, CLI commands, `.mjs` entry, `dist/LlamaClaw.app`, bundle IDs, Sparkle URLs (Swift binary refs preserved for Phase 4)
- [x] `fly.toml` / `fly.private.toml`: app name → `llamaclaw`, volume → `llamaclaw_data` (OPENCLAW_* env vars deferred to Phase 4)
- [x] `appcast.xml`: product name, GitHub repo URLs
- [ ] `render.yaml`: `OPENCLAW_STATE_DIR`, `OPENCLAW_WORKSPACE_DIR`, `OPENCLAW_GATEWAY_TOKEN` env var keys *(blocked: Phase 4 env var rename)*

---

## Phase 4 — Lower: Internal & Legacy 🔒

> These require coordinated source changes + migration logic. Do not change in isolation.

### Swift / Xcode App (requires build validation on Mac)
- [ ] Rename `apps/macos/Sources/OpenClaw/` directory → `LlamaClaw/` (update `Package.swift`)
- [ ] Rename other macOS source dirs: `OpenClawDiscovery`, `OpenClawIPC`, `OpenClawMacCLI`, `OpenClawProtocol` → `LlamaClaw*`
- [ ] `apps/macos/Package.swift`: module names, local package references
- [ ] Swift `import OpenClawProtocol`, `import OpenClawIPC`, `import OpenClawKit` → `LlamaClaw*` throughout `apps/`
- [ ] `apps/ios/project.yml`: remaining `OpenClawKit`, `OpenClawChatUI`, `OpenClawProtocol` package product refs (depend on `OpenClawKit` Swift package rename)
- [ ] `apps/shared/OpenClawKit/`: rename package, update `Package.swift`, all Swift source files
- [ ] `format:swift` script path: `apps/shared/OpenClawKit/Sources` → updated name
- [ ] `src/compat/legacy-names.ts`: remaining `LEGACY_CANVAS_HANDLER_NAMES` if needed

### Config State Dir & Env Vars (requires migration in source)
- [ ] `~/.openclaw/` state dir → `~/.llamaclaw/` (add migration logic in `src/infra/`)
- [ ] `openclaw.json` config filename → `llamaclaw.json` (add backward-compat read of old name)
- [ ] `OPENCLAW_*` env var prefix → `LLAMACLAW_*` throughout `src/` (with legacy fallback reads)
- [ ] Update `.env.example`: all `OPENCLAW_*` var names and `~/.openclaw/` paths
- [ ] Update `render.yaml`: `OPENCLAW_STATE_DIR`, `OPENCLAW_WORKSPACE_DIR`, `OPENCLAW_GATEWAY_TOKEN`

### Web UI Internal Names (requires backend + frontend in sync)
- [ ] `@customElement("openclaw-app")` → `"llamaclaw-app"` (+ all HTML `<openclaw-app>` usage)
- [ ] `window.__OPENCLAW_CONTROL_UI_BASE_PATH__` → `__LLAMACLAW_CONTROL_UI_BASE_PATH__`
- [ ] `/apps/openclaw` URL path prefix → `/apps/llamaclaw` (routing + backend serve path)

### Storage Keys (requires migration logic — old keys must remain readable)
- [ ] `"openclaw.control.settings.v1"` → `"llamaclaw.control.settings.v1"` + read legacy key
- [ ] `"openclaw-device-identity-v1"` → `"llamaclaw-device-identity-v1"` + read legacy key
- [ ] `"openclaw.device.auth.v1"` → `"llamaclaw.device.auth.v1"` + read legacy key
- [ ] `"openclaw.control.usage.date-params.v1"` → `"llamaclaw.control.usage.date-params.v1"` + read legacy key

### Misc Internal
- [ ] `ui/package.json`: `"openclaw-control-ui"` → `"llamaclaw-control-ui"`
- [ ] `tsconfig.plugin-sdk.dts.json`: audit for any `openclaw` references
- [ ] `packages/clawdbot`: assess whether to keep `clawdbot` compat shim or retire it
- [ ] `vitest.config.ts` exclude: `dist/OpenClaw.app` → `dist/LlamaClaw.app`
- [ ] `packages/moltbot`: assess rename
- [ ] GitHub Actions `OPENCLAW_*` secrets/env (requires repo settings update alongside code)

---

## Notes

- **Domain URLs** (`openclaw.ai`, `docs.openclaw.ai`): blocked until new domain is confirmed. ~524 references across 122+ files.
- **External GitHub links** (`github.com/openclaw/nix-openclaw`, etc.): leave as upstream references until equivalent repos exist.
- **Historical CHANGELOG entries**: preserve original issue/PR links — do not rewrite history.
- **Swift package rename** (`OpenClawKit`): highest-risk change; validate with a full Xcode build before committing.
- **`OPENCLAW_*` env vars in Phase 4**: add legacy-read support (read old var name if new one absent) to avoid breaking existing deployments.
