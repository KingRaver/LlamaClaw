---
summary: "CLI reference for `llamaclaw logs` (tail gateway logs via RPC)"
read_when:
  - You need to tail Gateway logs remotely (without SSH)
  - You want JSON log lines for tooling
title: "logs"
---

# `llamaclaw logs`

Tail Gateway file logs over RPC (works in remote mode).

Related:

- Logging overview: [Logging](/logging)

## Examples

```bash
llamaclaw logs
llamaclaw logs --follow
llamaclaw logs --json
llamaclaw logs --limit 500
llamaclaw logs --local-time
llamaclaw logs --follow --local-time
```

Use `--local-time` to render timestamps in your local timezone.
