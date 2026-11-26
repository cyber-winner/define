---
name: define-slice
description: >
  Inspect and edit files using define_outline and define_slice (symbol or
  bounded line ranges) instead of loading entire files into context.
---

# /define-slice

1. Run `define_outline` on the target file to inspect symbols and exact `start-end` line ranges.
2. Call `define_slice` with `symbol` (or `start_line` / `end_line`) for only the code block needed plus direct callers via `define_search`.
3. Edit cleanly on the first pass, then verify with `define_run` on the narrowest relevant test command.
