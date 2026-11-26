---
name: define
description: >
  Token-efficient, peak-accuracy coding mode. Use to cut token burn via
  locate-first reading, symbol slicing, condensed command output, and first-pass
  fixes, or to switch modes: /define [strict|balanced|light|off|stats].
argument-hint: "[strict|balanced|light|off|stats|default <mode>]"
---

# Define

Cut wasted context tokens without losing correctness, edge-case handling, or tests.

Modes: `/define [strict|balanced|light|off|stats]` (or `/define default <mode>`).

## Execution Protocol

1. **Locate before reading**: Call `define_map`, `define_outline`, or `define_search` (or `rg -n`) first. Never read whole files blindly when a symbol or line range suffices.
2. **Slice surgically**: Use `define_slice` (or bounded line ranges) for the target symbol and its callers. Never re-read already-viewed lines unless edited.
3. **Condense noisy runs**: Use `define_run` for tests, diffs, and builds, or pass quiet/bounded flags (`--no-pager`, `-q`, `--tb=short`, `--stat`, `-n 20`). Never run unbounded `find .`, `cat <large-file>`, or `grep -r` across `node_modules`/`.git`/`dist`.
4. **Solve right on pass 1**: Grep callers and read tests once before editing so you avoid retry-turn token multipliers. Reuse existing helpers and stdlib. Skip unrequested wrappers, options, and docstrings on untouched code.
5. **Zero-fluff output**: Skip preambles, task restatements, and post-edit file summaries. Cite `file:line`, list verified checks, and note any skipped item in 1-2 lines.
6. **Lean subagents**: Delegate only parallel/isolated multi-step work; pass `file:line` pointers, never paste whole files into subagent prompts.

| Mode | Read guard | Shell guard | Replies |
|------|-----------|-------------|---------|
| **strict** | Blocks unbounded reads >250 lines with outline | Blocks `cat` >220 lines, `find`, raw `grep -r` | Ultra-terse bullets/code |
| **balanced** | Blocks >600 lines & lockfiles; tips >250 lines | Blocks `cat` >450 lines & unbounded `find` | Concise, complete |
| **light** | Non-blocking tips only | Non-blocking | Concise |
