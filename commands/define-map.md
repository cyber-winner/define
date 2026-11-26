---
description: Build and persist a whole-repo map (.define/map.md) reused automatically in future sessions
argument-hint: "[--refresh | query]"
---

Create or refresh the persistent repository map (`$ARGUMENTS`):

1. Call `define_map` with `save: true` (pass `refresh: true` if `--refresh` is set, or `query` if specified).
2. Confirm the saved `.define/map.md` & `.define/map.json` counts and key entry points concisely without full-file reads. Future sessions auto-load and incrementally sync this map.
