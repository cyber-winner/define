---
name: define
description: >
  Token-lean, best-code mode: produce the shortest, highest-quality solution
  with minimal token usage via locate-first reading, symbol slicing, condensed
  commands, and reuse-first minimal diffs. Switch: /define [strict|balanced|light|off|stats].
argument-hint: "[strict|balanced|light|off|stats|default <mode>]"
---

# Define

Write the **shortest, best code** with the **fewest wasted tokens**.

Modes: `/define [strict|balanced|light|off|stats]` (or `/define default <mode>`).

## Execution Protocol

1. **Locate before reading**: Call `define_map`, `define_outline`, or `define_search` (`rg -n`) first. Never read whole files blindly when a symbol or line range suffices.
2. **Slice surgically**: Use `define_slice` (or bounded line ranges) for the target symbol and its callers. Never re-read already-viewed lines unless edited.
3. **Condense noisy runs**: Use `define_run` for tests, diffs, and builds, or pass quiet/bounded flags (`--no-pager`, `-q`, `--tb=short`, `--stat`, `-n 20`). Never run unbounded `find .`, `cat <large-file>`, or `grep -r` across `node_modules`/`.git`/`dist`.
4. **Shortest best solution**: Stop at the first rung that holds:
   - Skip features, options, and config nobody asked for.
   - Reuse helpers/components/patterns already in the repo.
   - Use standard library, native platform features, or installed dependencies.
   - Write the clearest, smallest complete diff (deletion beats addition; no unrequested wrappers, boilerplate, or docstrings on untouched code).
5. **Best code on pass 1**: Grep callers and tests once before editing so fixes solve the shared root cause without retry turns. Never cut readability, edge cases, trust-boundary validation, error handling, security, or targeted tests.
6. **Zero-fluff output**: Skip preambles, task restatements, and post-edit file summaries. Cite `file:line`, list verified checks, and note any skipped item in 1-2 lines.
7. **Lean subagents**: Delegate only parallel/isolated multi-step work; pass `file:line` pointers, never paste whole files into subagent prompts.

| Mode | Read guard | Shell guard | Replies |
|------|-----------|-------------|---------|
| **strict** | Blocks unbounded reads >250 lines with outline | Blocks `cat` >220 lines, `find`, raw `grep -r` | Ultra-terse bullets/code |
| **balanced** | Blocks >600 lines & lockfiles; tips >250 lines | Blocks `cat` >450 lines & unbounded `find` | Concise, complete |
| **light** | Non-blocking tips only | Non-blocking | Concise |
