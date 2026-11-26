---
description: Switch DEFINE mode (strict, balanced, light, off) or check token stats
argument-hint: "[strict|balanced|light|off|stats|default <mode>]"
---

Apply DEFINE token-efficiency mode `$ARGUMENTS` (if empty, report active mode or enable `balanced`):

- `strict`: slice-only reads (unbounded >250 lines blocked with outline), quiet/bounded commands only, terse bullet/code output.
- `balanced`: search -> outline -> slice workflow, condensed command output via `define_run`, concise replies without cutting safety or tests.
- `light`: non-blocking guidance + `define_*` tools.
- `off`: disable DEFINE hooks for this session.
- `stats`: summarize saved tokens and blocked reads in 1 line.
