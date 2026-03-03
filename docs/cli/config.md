---
summary: "CLI reference for `llamaclaw config` (get/set/unset/file/validate)"
read_when:
  - You want to read or edit config non-interactively
title: "config"
---

# `llamaclaw config`

Config helpers: get/set/unset/validate values by path and print the active
config file. Run without a subcommand to open
the configure wizard (same as `llamaclaw configure`).

## Examples

```bash
llamaclaw config file
llamaclaw config get browser.executablePath
llamaclaw config set browser.executablePath "/usr/bin/google-chrome"
llamaclaw config set agents.defaults.heartbeat.every "2h"
llamaclaw config set agents.list[0].tools.exec.node "node-id-or-name"
llamaclaw config unset tools.web.search.apiKey
llamaclaw config validate
llamaclaw config validate --json
```

## Paths

Paths use dot or bracket notation:

```bash
llamaclaw config get agents.defaults.workspace
llamaclaw config get agents.list[0].id
```

Use the agent list index to target a specific agent:

```bash
llamaclaw config get agents.list
llamaclaw config set agents.list[1].tools.exec.node "node-id-or-name"
```

## Values

Values are parsed as JSON5 when possible; otherwise they are treated as strings.
Use `--strict-json` to require JSON5 parsing. `--json` remains supported as a legacy alias.

```bash
llamaclaw config set agents.defaults.heartbeat.every "0m"
llamaclaw config set gateway.port 19001 --strict-json
llamaclaw config set channels.whatsapp.groups '["*"]' --strict-json
```

## Subcommands

- `config file`: Print the active config file path (resolved from `OPENCLAW_CONFIG_PATH` or default location).

Restart the gateway after edits.

## Validate

Validate the current config against the active schema without starting the
gateway.

```bash
llamaclaw config validate
llamaclaw config validate --json
```
