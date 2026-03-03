---
summary: "CLI reference for `llamaclaw reset` (reset local state/config)"
read_when:
  - You want to wipe local state while keeping the CLI installed
  - You want a dry-run of what would be removed
title: "reset"
---

# `llamaclaw reset`

Reset local config/state (keeps the CLI installed).

```bash
llamaclaw reset
llamaclaw reset --dry-run
llamaclaw reset --scope config+creds+sessions --yes --non-interactive
```
