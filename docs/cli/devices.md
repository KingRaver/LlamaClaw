---
summary: "CLI reference for `llamaclaw devices` (device pairing + token rotation/revocation)"
read_when:
  - You are approving device pairing requests
  - You need to rotate or revoke device tokens
title: "devices"
---

# `llamaclaw devices`

Manage device pairing requests and device-scoped tokens.

## Commands

### `llamaclaw devices list`

List pending pairing requests and paired devices.

```
llamaclaw devices list
llamaclaw devices list --json
```

### `llamaclaw devices remove <deviceId>`

Remove one paired device entry.

```
llamaclaw devices remove <deviceId>
llamaclaw devices remove <deviceId> --json
```

### `llamaclaw devices clear --yes [--pending]`

Clear paired devices in bulk.

```
llamaclaw devices clear --yes
llamaclaw devices clear --yes --pending
llamaclaw devices clear --yes --pending --json
```

### `llamaclaw devices approve [requestId] [--latest]`

Approve a pending device pairing request. If `requestId` is omitted, LlamaClaw
automatically approves the most recent pending request.

```
llamaclaw devices approve
llamaclaw devices approve <requestId>
llamaclaw devices approve --latest
```

### `llamaclaw devices reject <requestId>`

Reject a pending device pairing request.

```
llamaclaw devices reject <requestId>
```

### `llamaclaw devices rotate --device <id> --role <role> [--scope <scope...>]`

Rotate a device token for a specific role (optionally updating scopes).

```
llamaclaw devices rotate --device <deviceId> --role operator --scope operator.read --scope operator.write
```

### `llamaclaw devices revoke --device <id> --role <role>`

Revoke a device token for a specific role.

```
llamaclaw devices revoke --device <deviceId> --role node
```

## Common options

- `--url <url>`: Gateway WebSocket URL (defaults to `gateway.remote.url` when configured).
- `--token <token>`: Gateway token (if required).
- `--password <password>`: Gateway password (password auth).
- `--timeout <ms>`: RPC timeout.
- `--json`: JSON output (recommended for scripting).

Note: when you set `--url`, the CLI does not fall back to config or environment credentials.
Pass `--token` or `--password` explicitly. Missing explicit credentials is an error.

## Notes

- Token rotation returns a new token (sensitive). Treat it like a secret.
- These commands require `operator.pairing` (or `operator.admin`) scope.
- `devices clear` is intentionally gated by `--yes`.
- If pairing scope is unavailable on local loopback (and no explicit `--url` is passed), list/approve can use a local pairing fallback.
