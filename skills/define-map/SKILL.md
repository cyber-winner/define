---
name: define-map
description: >
  Map a repository or directory with minimal tokens using define_map and
  define_search instead of recursive directory listing or full-file reads.
---

# /define-map

Build a minimal mental model of the codebase before reading files.

1. Run `define_map` (optionally with `query` matching the feature/bug keywords and `budget: 2200`).
2. If you need call sites or definitions across files, run `define_search` with `max_matches: 30`.
3. Only inspect candidate files via `define_outline` first, then `define_slice` for the exact symbol.
4. Report the architecture or located entry points as compact `file:line` bullets.
