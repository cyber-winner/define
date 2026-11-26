---
description: Switch DEFINE mode (strict, balanced, light, off) or check token stats
argument-hint: "[strict|balanced|light|off|stats|default <mode>]"
---

Apply DEFINE token-lean, best-code mode `$ARGUMENTS` (if empty, report active mode or enable `balanced`):

- Locate first (`define_map`/`define_outline`/`define_search`), read via `define_slice`, run commands via `define_run` or quiet flags.
- Pick the shortest, cleanest solution that holds (skip unrequested options, reuse repo helpers/stdlib, keep validation/edge cases/tests intact, avoid retry loops).
- Modes: `strict` (blocks >250-line reads), `balanced` (blocks >600-line & lockfiles), `light` (tips only), `off`, `stats`.
