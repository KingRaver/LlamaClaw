---
summary: "Uninstall LlamaClaw completely (CLI, service, state, workspace)"
read_when:
  - You want to remove LlamaClaw from a machine
  - The gateway service is still running after uninstall
title: "Uninstall"
---

# Uninstall

Two paths:

- **Easy path** if `llamaclaw` is still installed.
- **Manual service removal** if the CLI is gone but the service is still running.

## Easy path (CLI still installed)

Recommended: use the built-in uninstaller:

```bash
llamaclaw uninstall
```

Non-interactive (automation / npx):

```bash
llamaclaw uninstall --all --yes --non-interactive
npx -y llamaclaw uninstall --all --yes --non-interactive
```

Manual steps (same result):

1. Stop the gateway service:

```bash
llamaclaw gateway stop
```

2. Uninstall the gateway service (launchd/systemd/schtasks):

```bash
llamaclaw gateway uninstall
```

3. Delete state + config:

```bash
rm -rf "${OPENCLAW_STATE_DIR:-$HOME/.openclaw}"
```

If you set `OPENCLAW_CONFIG_PATH` to a custom location outside the state dir, delete that file too.

4. Delete your workspace (optional, removes agent files):

```bash
rm -rf ~/.openclaw/workspace
```

5. Remove the CLI install (pick the one you used):

```bash
npm rm -g llamaclaw
pnpm remove -g llamaclaw
bun remove -g llamaclaw
```

6. If you installed the macOS app:

```bash
rm -rf /Applications/LlamaClaw.app
```

Notes:

- If you used profiles (`--profile` / `OPENCLAW_PROFILE`), repeat step 3 for each state dir (defaults are `~/.openclaw-<profile>`).
- In remote mode, the state dir lives on the **gateway host**, so run steps 1-4 there too.

## Manual service removal (CLI not installed)

Use this if the gateway service keeps running but `llamaclaw` is missing.

### macOS (launchd)

Default label is `ai.llamaclaw.gateway` (or `ai.llamaclaw.<profile>`; legacy `com.llamaclaw.*` may still exist):

```bash
launchctl bootout gui/$UID/ai.llamaclaw.gateway
rm -f ~/Library/LaunchAgents/ai.llamaclaw.gateway.plist
```

If you used a profile, replace the label and plist name with `ai.llamaclaw.<profile>`. Remove any legacy `com.llamaclaw.*` plists if present.

### Linux (systemd user unit)

Default unit name is `llamaclaw-gateway.service` (or `llamaclaw-gateway-<profile>.service`):

```bash
systemctl --user disable --now llamaclaw-gateway.service
rm -f ~/.config/systemd/user/llamaclaw-gateway.service
systemctl --user daemon-reload
```

### Windows (Scheduled Task)

Default task name is `LlamaClaw Gateway` (or `LlamaClaw Gateway (<profile>)`).
The task script lives under your state dir.

```powershell
schtasks /Delete /F /TN "LlamaClaw Gateway"
Remove-Item -Force "$env:USERPROFILE\.llamaclaw\gateway.cmd"
```

If you used a profile, delete the matching task name and `~\.llamaclaw-<profile>\gateway.cmd`.

## Normal install vs source checkout

### Normal install (install.sh / npm / pnpm / bun)

If you used `https://openclaw.ai/install.sh` or `install.ps1`, the CLI was installed with `npm install -g llamaclaw@latest`.
Remove it with `npm rm -g llamaclaw` (or `pnpm remove -g` / `bun remove -g` if you installed that way).

### Source checkout (git clone)

If you run from a repo checkout (`git clone` + `llamaclaw ...` / `bun run llamaclaw ...`):

1. Uninstall the gateway service **before** deleting the repo (use the easy path above or manual service removal).
2. Delete the repo directory.
3. Remove state + workspace as shown above.
