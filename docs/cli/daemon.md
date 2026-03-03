---
summary: "CLI reference for `llamaclaw daemon` (legacy alias for gateway service management)"
read_when:
  - You still use `llamaclaw daemon ...` in scripts
  - You need service lifecycle commands (install/start/stop/restart/status)
title: "daemon"
---

# `llamaclaw daemon`

Legacy alias for Gateway service management commands.

`llamaclaw daemon ...` maps to the same service control surface as `llamaclaw gateway ...` service commands.

## Usage

```bash
llamaclaw daemon status
llamaclaw daemon install
llamaclaw daemon start
llamaclaw daemon stop
llamaclaw daemon restart
llamaclaw daemon uninstall
```

## Subcommands

- `status`: show service install state and probe Gateway health
- `install`: install service (`launchd`/`systemd`/`schtasks`)
- `uninstall`: remove service
- `start`: start service
- `stop`: stop service
- `restart`: restart service

## Common options

- `status`: `--url`, `--token`, `--password`, `--timeout`, `--no-probe`, `--deep`, `--json`
- `install`: `--port`, `--runtime <node|bun>`, `--token`, `--force`, `--json`
- lifecycle (`uninstall|start|stop|restart`): `--json`

## Prefer

Use [`llamaclaw gateway`](/cli/gateway) for current docs and examples.
