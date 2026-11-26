---
name: define-map
description: >
  Create or refresh a persistent repository map (.define/map.md & .define/map.json)
  that future sessions automatically reuse so the AI never re-learns the codebase structure.
argument-hint: "[--refresh | query]"
---

# /define-map

Build and persist a compact whole-repository structural map for immediate and future reuse.

1. Call `define_map` with `save: true` (add `refresh: true` if `--refresh` was requested, or `query` if narrowing).
   - Without MCP, run `node scripts/map.js` (or `define-map`).
2. This writes:
   - `.define/map.md` — human- and agent-readable structural index (stack, entry points, scripts, files, and `symbol:line` ranges).
   - `.define/map.json` — incremental `mtime`/`size` cache. Future sessions (`SessionStart` hook and `define_map`) automatically detect `.define/map.json`, refresh only modified files in milliseconds, and reuse the map with zero re-exploration.
3. Confirm in 2–4 concise lines: file/symbol counts saved, stack/entry points, and `.define/map.md`.
