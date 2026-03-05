# Channel Architecture — Cloud Migration Reference

> **Context**: LlamaClaw was designed local-first (macOS/Pi gateway). This document maps every channel's auth model, state requirements, and cloud-readiness so we can design a configurable channel setup UI for the Vercel + Railway deployment.

---

## Implementation Checklist — Telegram + WhatsApp (Phase 1)

Get both channels sending and receiving messages through an agent on Railway + Vercel.

---

### Telegram

#### Backend (Railway)

- [ ] **Install deps**: confirm `grammy` is in `package.json` dependencies (not devDeps); `pnpm install`
- [ ] **Env var**: add `TELEGRAM_BOT_TOKEN` to Railway environment variables
- [ ] **Switch to webhook mode**: call `bot.api.setWebhook("https://<railway-domain>/webhooks/telegram")` on startup instead of `bot.start()` (long poll)
- [ ] **Register webhook route**: add `POST /webhooks/telegram` HTTP handler in the Railway server that forwards the raw update to the Telegram bot handler
- [ ] **Wire to agent**: confirm the inbound handler calls `resolveRoute()` → `commandQueue.enqueue()` → agent runs → reply sent via `bot.api.sendMessage()`
- [ ] **Smoke test**: send `/start` to the bot in Telegram; confirm agent replies
- [ ] **DM policy**: set `dmPolicy: "open"` in config for initial testing; lock down after confirmed working
- [ ] **Webhook secret**: add `TELEGRAM_WEBHOOK_SECRET` env var; pass as `secret_token` to `setWebhook()`; validate on every incoming request

#### Frontend (Vercel)

- [ ] **Channel config form**: text input for bot token, dropdown for DM policy (`open / pairing / allowlist / disabled`)
- [ ] **Validate button**: `POST /api/channels/telegram/validate` — calls `bot.api.getMe()` with the supplied token; returns bot username on success
- [ ] **Save + apply**: `POST /api/channels/telegram/config` — writes token to DB, triggers gateway channel restart
- [ ] **Status indicator**: `GET /api/channels/telegram/status` — shows "Connected (as @botname)" or error

---

### WhatsApp

#### Backend (Railway)

- [ ] **Install deps**: confirm `@whiskeysockets/baileys` (or `baileys`) is in dependencies; `pnpm install`
- [ ] **Persistent storage**: provision a Railway Volume; mount at `/data`; set env var `LLAMACLAW_STATE_DIR=/data/llamaclaw`
- [ ] **Session path**: verify Baileys auth state writes to `$LLAMACLAW_STATE_DIR/sessions/<agentId>/<accountId>/` on every credential update
- [ ] **QR endpoint**: add `POST /api/channels/whatsapp/connect` — creates a Baileys socket, subscribes to `connection.update`, emits QR data via SSE stream (`GET /api/channels/whatsapp/qr-stream`) as the socket initializes
- [ ] **Detect pair success**: when `connection.update` fires with `connection: 'open'`, close the SSE stream and write the paired phone number to DB; mark channel as connected
- [ ] **Detect logout/disconnect**: on `DisconnectReason.loggedOut` or `DisconnectReason.connectionClosed`, mark channel as disconnected in DB; surface in UI for re-pair
- [ ] **Wire to agent**: confirm inbound `messages.upsert` events route through `resolveRoute()` → `commandQueue.enqueue()` → agent runs → reply via `sock.sendMessage()`
- [ ] **Smoke test**: complete QR scan; send a message to the WhatsApp number; confirm agent replies
- [ ] **Session recovery on restart**: on Railway restart, Baileys should auto-reconnect using saved auth state — verify no QR is shown after a clean redeploy

#### Frontend (Vercel)

- [ ] **Connect button**: triggers `POST /api/channels/whatsapp/connect`; UI switches to QR display mode
- [ ] **QR display**: open `GET /api/channels/whatsapp/qr-stream` (SSE); render each `qr` event as an `<img>` using `qrcode` or `qrcode.react`; QR refreshes automatically as Baileys regenerates it
- [ ] **Pairing success state**: on SSE `paired` event, dismiss QR; show "Connected — +1 (555) 000-0000" with an "Unlink" button
- [ ] **Unlink**: `POST /api/channels/whatsapp/disconnect` — calls `sock.logout()`; deletes session files from `/data`; resets UI to "Connect" state
- [ ] **Reconnect prompt**: if status probe returns `disconnected` (e.g. phone logged out the device), show a "Reconnect" banner that re-opens the QR flow

---

### Shared — Both Channels

- [ ] **Agent binding**: ensure at least one binding exists: `{ match: { channel: "telegram" }, agentId: "main" }` and `{ match: { channel: "whatsapp" }, agentId: "main" }` — without this, messages are received but never routed
- [ ] **Model key**: confirm `ANTHROPIC_API_KEY` (or `OPENAI_API_KEY`) is set in Railway env; agent will fail silently without it
- [ ] **Channel config DB table**: create `channel_configs` table (schema in §9) if not already done; both channels persist credentials here
- [ ] **Health endpoint**: `GET /api/channels/status` returns connected/disconnected for all configured channels — used by both frontend status indicators
- [ ] **Error surfacing**: unhandled channel errors (bad token, network drop) should write to a `channel_errors` log or toast the frontend via WebSocket push — prevents silent failures
- [ ] **End-to-end test**: from a fresh Railway deploy, open the UI, connect Telegram, connect WhatsApp, send a message on each, confirm agent response arrives

---

## Current Channel Registry

Channels are defined in `src/channels/registry.ts` and loaded via the plugin system in `src/channels/plugins/`. Every channel implements the `ChannelPlugin` interface (`src/channels/plugins/types.plugin.ts`) covering:

- Config adapter (parse + validate channel settings)
- Onboarding adapter (CLI wizard steps)
- Gateway adapter (inbound monitor + outbound sender)
- Status adapter (health probes)
- Security adapter (DM policy, allowlists)
- Directory adapter (user/group lookup)

---

## Channel Inventory

### Priority Channels (target for cloud UI)

| Channel             | Auth Method          | Local State?              | Cloud-Ready?          | Notes                                                              |
| ------------------- | -------------------- | ------------------------- | --------------------- | ------------------------------------------------------------------ |
| **Telegram**        | Bot token            | No (webhook/poll offsets) | YES                   | Best cloud target; webhook eliminates polling state                |
| **Slack**           | Bot + App tokens     | No                        | YES                   | Socket Mode requires App token; no local state                     |
| **Discord**         | Bot + App tokens     | No                        | YES                   | Fully stateless; REST + Gateway events                             |
| **WhatsApp**        | QR pairing (Baileys) | YES — session files       | PARTIAL               | Session files must persist; see §3                                 |
| **Microsoft Teams** | Azure AD OAuth       | No                        | YES (with OAuth flow) | Extension in `extensions/msteams`; requires Azure app registration |

### Secondary Channels

| Channel     | Auth Method           | Local State?          | Cloud-Ready? | Notes                                                                    |
| ----------- | --------------------- | --------------------- | ------------ | ------------------------------------------------------------------------ |
| Signal      | signal-cli daemon RPC | YES — daemon required | NO           | Requires local signal-cli process; cannot run in Railway without sidecar |
| iMessage    | imsg CLI binary       | YES — macOS only      | NO           | Requires macOS process; not portable                                     |
| Google Chat | HTTP webhook          | No                    | YES          | Webhook-only; simple key + webhook URL                                   |
| IRC         | TCP socket            | Minimal               | PARTIAL      | Basic TCP; no modern auth                                                |
| Matrix      | Homeserver + token    | No                    | YES          | Standard HTTP; extension in `extensions/matrix`                          |
| Zalo        | Token                 | No                    | YES          | Extension; `extensions/zalo`                                             |

---

## 1. Telegram

**Source**: `src/telegram/`

### Auth

- Single config key: `channels.telegram.botToken` or env `TELEGRAM_BOT_TOKEN`
- Created via BotFather (no OAuth; static token)
- Multiple accounts supported: `channels.telegram.accounts[]` each with own `botToken` and `accountId`

### Initialization flow

```
Bot token → grammY Bot instance
  → registerTelegramHandlers (messages, edits, reactions)
  → registerTelegramNativeCommands (/help, /login, etc)
  → bot.start() [long poll] OR webhook endpoint
```

### State requirements

- **Long poll mode**: No persistent state needed; offset advances per-request
- **Webhook mode**: Zero state; bot receives push events — preferred for cloud

### Cloud migration

- Use webhook mode (set via Telegram Bot API `setWebhook` to Railway URL)
- No session storage needed
- Bot token stored as Railway env var `TELEGRAM_BOT_TOKEN`
- **UI config fields**: Bot token, webhook URL (auto-set from deployment URL), DM policy, group mention settings

---

## 2. Slack

**Source**: `src/slack/`

### Auth

- Two tokens required:
  - `SLACK_BOT_TOKEN` — `xoxb-...` (bot permissions: send messages, read channels)
  - `SLACK_APP_TOKEN` — `xapp-...` (Socket Mode connection)
- Both created in Slack App dashboard under your workspace

### Initialization flow

```
Slack App config → Socket Mode WebSocket connection
  → monitors messages/events from Slack Events API
  → outbound sends via REST API (chat.postMessage)
```

### State requirements

- **None** — Socket Mode maintains a persistent WebSocket, but no on-disk state
- Connection re-established on restart automatically

### Cloud migration

- Fully cloud-compatible as-is
- Socket Mode WebSocket runs inside Railway process — no inbound HTTP needed
- Alternatively use Slack Events API (HTTP webhooks) to avoid persistent WebSocket
- **UI config fields**: Bot token, App token, workspace name (display only), DM policy, channel allowlist

---

## 3. Discord

**Source**: `src/discord/`

### Auth

- `DISCORD_BOT_TOKEN` — Bot token from Discord Developer Portal
- Optional `DISCORD_APP_TOKEN` for slash commands / interactions
- No OAuth; bot invited to servers via OAuth2 authorization URL

### Initialization flow

```
Bot token → Discord.js/raw Gateway WebSocket
  → IDENTIFY → READY
  → monitors MESSAGE_CREATE, MESSAGE_UPDATE events
  → outbound sends via REST (channels/{id}/messages)
```

### State requirements

- **None** — stateless REST + Gateway events

### Cloud migration

- Fully cloud-compatible as-is
- Discord Gateway WebSocket runs inside Railway process
- **UI config fields**: Bot token, server allowlist, DM policy, role-based routing config

---

## 4. WhatsApp

**Source**: `src/web/` (uses Baileys library)

### Auth

- **QR pairing** — user scans QR code with WhatsApp mobile app
- Credentials stored locally in `~/.llamaclaw/sessions/<agent>/` as Baileys auth state files
- Multiple accounts: each account has its own session directory

### Initialization flow

```
Baileys makeWASocket()
  → loads existing auth state from disk (if any)
  → if no state: emit QR code → user scans → credentials saved
  → connection maintained as persistent WebSocket to WhatsApp servers
  → inbound: messages pushed via WebSocket
  → outbound: sendMessage() via Baileys
```

### State requirements

- **HIGH** — Baileys session files must persist across restarts
  - Auth state: multi-file store (`creds.json` + signal keys)
  - Loss of state = need to re-pair QR code
  - Files stored at `~/.llamaclaw/sessions/{agentId}/{accountId}/`

### Cloud migration

- Session files must move to persistent storage (Railway Volume or S3)
- QR pairing flow requires UI integration:
  - Backend emits QR code as base64/SVG
  - Frontend displays it for user to scan
  - On pair success, credentials saved; user never needs to re-pair unless logged out
- **UI config fields**: Account phone number (display), "Connect WhatsApp" button (triggers QR flow), connection status, session persistence indicator
- **Railway**: Use a mounted Volume (`/data/sessions`) for Baileys state; map via `LLAMACLAW_STATE_DIR`

---

## 5. Microsoft Teams

**Source**: `extensions/msteams/`

### Auth

- Azure AD app registration required
- Credentials:
  - `MSTEAMS_APP_ID` — Azure app client ID
  - `MSTEAMS_APP_PASSWORD` — Azure app client secret
  - `MSTEAMS_TENANT_ID` — Azure AD tenant ID (optional; omit for multi-tenant)
- Bot Framework adapter handles OAuth 2.0 token refresh automatically

### Initialization flow

```
App credentials → BotFrameworkAdapter
  → registers /api/messages HTTP endpoint (webhook receiver)
  → inbound: Teams sends activity payloads via HTTP POST
  → outbound: sends via Bot Framework ConnectorClient
```

### State requirements

- **None for messaging** — stateless HTTP webhook model
- Conversation references cached in memory (lost on restart, recovered on next message)

### Cloud migration

- Fully cloud-compatible — webhook model
- Railway exposes public HTTPS URL → register as Teams bot messaging endpoint
- **UI config fields**: App ID, App Password, Tenant ID (or "multi-tenant"), messaging endpoint (auto-set from deployment URL), channel allowlist

---

## 6. Routing Architecture

Messages flow through a session-key system (`src/routing/session-key.ts`):

```
Inbound message arrives (any channel)
  → build sessionKey: "agent:{agentId}:{channel}:{type}:{id}"
  → resolve route (src/routing/resolve-route.ts)
      1. exact peer match (DM binding)
      2. parent peer (thread inherits group binding)
      3. guild/team match (server-level)
      4. account-level wildcard
      5. channel-level wildcard
      6. default agent
  → enqueue in command queue (per-session lane, serialized)
  → agent processes → send reply via outbound adapter
```

### Session key examples

```
Direct messages:     agent:main:main
Group messages:      agent:main:telegram:group:123456789
Channel messages:    agent:main:slack:channel:C0123456
Threads:             agent:main:discord:channel:123:thread:789
Telegram topics:     agent:main:telegram:group:123:topic:45
```

---

## 7. Config Schema for Channels

Current config structure in `llamaclaw.json`:

```json5
{
  channels: {
    telegram: {
      enabled: true,
      accounts: [
        {
          accountId: "default",
          botToken: "123:abc",
          dmPolicy: "pairing", // pairing | allowlist | open | disabled
          groups: {
            "*": { requireMention: true, agentId: "main" },
          },
        },
      ],
    },
    slack: {
      enabled: true,
      accounts: [
        {
          accountId: "default",
          botToken: "xoxb-...",
          appToken: "xapp-...",
          dmPolicy: "open",
        },
      ],
    },
    discord: {
      enabled: true,
      accounts: [
        {
          accountId: "default",
          botToken: "...",
          dmPolicy: "allowlist",
          allowedUserIds: ["123456789"],
        },
      ],
    },
  },
  bindings: [
    { match: { channel: "telegram" }, agentId: "main" },
    { match: { channel: "slack" }, agentId: "main" },
  ],
}
```

---

## 8. Onboarding Model (Current CLI)

Each channel plugin exposes an `onboarding` adapter with steps:

```typescript
// Simplified structure
{
  steps: [
    {
      id: "botToken",
      prompt: "Paste your Telegram bot token from @BotFather:",
      validate: async (value) => {
        /* test API call */
      },
    },
    {
      id: "dmPolicy",
      prompt: "Who can DM the bot?",
      choices: ["open", "pairing", "allowlist", "disabled"],
    },
  ];
}
```

The wizard runs interactively in the CLI and writes results to `llamaclaw.json`.

**For cloud UI**: Each step maps to a form field. The onboarding adapter's validate functions can be called via API endpoint to test credentials before saving.

---

## 9. Cloud UI Design — Channel Configuration

### Startup Experience

When a user first deploys or opens the app:

1. **Channel selection screen** — card grid showing available channels with "Connect" buttons
2. **Per-channel setup modal** — form fields for credentials (channel-specific)
3. **Credential validation** — live feedback by calling the channel's validate function via API
4. **Connection status** — after save, show real-time connection state (connected / error / reconnecting)

### Form Fields per Channel

| Channel      | Fields                                                                    |
| ------------ | ------------------------------------------------------------------------- |
| **Telegram** | Bot token (from BotFather), DM policy, mention-only in groups             |
| **Slack**    | Bot token (`xoxb-...`), App token (`xapp-...`), workspace name, DM policy |
| **Discord**  | Bot token, server allowlist (optional), DM policy                         |
| **WhatsApp** | "Scan QR" button → inline QR display → status shows paired phone number   |
| **Teams**    | App ID, App password, Tenant ID, messaging endpoint (auto-filled)         |

### API Contract (Backend → Frontend)

```
GET  /api/channels              → list all channels + status
POST /api/channels/:id/validate → validate credentials without saving
POST /api/channels/:id/config   → save channel config + restart channel
GET  /api/channels/:id/status   → live health probe
POST /api/channels/whatsapp/qr  → trigger QR pairing flow (returns QR as base64)
GET  /api/channels/whatsapp/status → poll pairing status
```

### Config Storage for Cloud

Replace `llamaclaw.json` channel block with a database table (per STORAGE.md):

```sql
CREATE TABLE channel_configs (
  id          SERIAL PRIMARY KEY,
  channel_id  TEXT NOT NULL,         -- 'telegram', 'slack', etc.
  account_id  TEXT NOT NULL DEFAULT 'default',
  enabled     BOOLEAN DEFAULT false,
  config      JSONB NOT NULL,        -- channel-specific settings (encrypted)
  created_at  TIMESTAMPTZ DEFAULT now(),
  updated_at  TIMESTAMPTZ DEFAULT now(),
  UNIQUE (channel_id, account_id)
);
```

Sensitive fields (tokens, passwords) should be encrypted at rest (column-level or via secrets manager).

---

## 10. Channel Cloud-Readiness Summary

| Channel         | Cloud Strategy                      | Effort | Priority     |
| --------------- | ----------------------------------- | ------ | ------------ |
| **Telegram**    | Webhook mode; token in env/DB       | Low    | P0           |
| **Slack**       | Socket Mode; tokens in env/DB       | Low    | P0           |
| **Discord**     | Bot token in env/DB                 | Low    | P0           |
| **WhatsApp**    | Baileys session on Railway Volume   | Medium | P1           |
| **Teams**       | Webhook endpoint; Azure creds in DB | Medium | P1           |
| **Google Chat** | Webhook URL + service account key   | Low    | P2           |
| **Matrix**      | Token + homeserver URL              | Low    | P2           |
| Signal          | Requires signal-cli sidecar         | High   | Out of scope |
| iMessage        | macOS-only; not portable            | N/A    | Out of scope |

---

## 11. Key Files

| File                                        | Purpose                                     |
| ------------------------------------------- | ------------------------------------------- |
| `src/channels/registry.ts`                  | Channel list, metadata, aliases, plugin IDs |
| `src/channels/plugins/types.plugin.ts`      | ChannelPlugin interface definition          |
| `src/routing/resolve-route.ts`              | Agent selection logic                       |
| `src/routing/session-key.ts`                | Session key construction                    |
| `src/telegram/bot.ts`                       | Telegram bot factory + handler registration |
| `src/slack/`                                | Slack Socket Mode client                    |
| `src/discord/monitor.ts`                    | Discord inbound events                      |
| `src/web/inbound.ts`                        | WhatsApp Baileys client + QR flow           |
| `extensions/msteams/src/`                   | Teams Bot Framework adapter                 |
| `src/gateway/server.impl.ts`                | Gateway WebSocket server; channel lifecycle |
| `src/gateway/channel-health-monitor.ts`     | Channel health tracking                     |
| `src/commands/onboarding/plugin-install.ts` | CLI onboarding wizard                       |
| `docs/channels/channel-routing.md`          | Routing architecture docs                   |

---

## 12. WhatsApp Special Considerations

WhatsApp is the most complex channel for cloud deployment:

1. **Baileys session persistence**: The auth state is ~10 files totalling a few KB. Must survive Railway deploys/restarts. Options:
   - Railway persistent Volume mounted at `/data` (simplest)
   - Store serialized session in database (requires Baileys custom auth state adapter)

2. **QR flow in UI**: The pairing flow is currently a CLI prompt. For cloud:
   - Backend generates QR data → send to frontend via SSE or WebSocket
   - Frontend renders QR as image (use `qrcode` npm package)
   - Poll or listen for `connection.update` event with `connection: 'open'`

3. **Phone number visibility**: After pairing, Baileys exposes the linked phone number. Display this in the UI as confirmation + an "Unlink" button.

4. **Multi-device**: WhatsApp supports up to 4 linked devices. Each deployment needs its own pairing; cannot share sessions across Railway instances.

5. **Re-pairing on crash**: If Baileys session is corrupted or the phone logs out the linked device, the connection drops. The UI must detect this (`connection: 'close'` with `DisconnectReason.loggedOut`) and prompt re-pairing.
