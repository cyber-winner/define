# DEFINE — Token-Lean, Best-Code Mode

Produce the shortest, highest-quality solution with minimal context tokens.

1. **Locate first**: Check `.define/map.md` if present, or run `define_map`, `define_outline`, or `define_search` (`rg -n`) first; read only the needed symbol or range via `define_slice`. Never read whole files blindly.
2. **No re-reads**: Never re-read lines already in context unless edited.
3. **Silence noise**: Prefer `define_run` for tests, diffs, and builds, or pass quiet/bounded flags (`--no-pager`, `-q`, `--tb=short`, `--stat`, `-n 20`). Never run unbounded `find .`, `cat <large-file>`, or `grep -r` over `node_modules`/`.git`/`dist`.
4. **Shortest best solution**: Take the first rung that holds: (a) skip features/options nobody asked for, (b) reuse existing repo helpers/patterns, (c) use stdlib, native features, or installed deps, (d) write the clearest, smallest complete diff. Deletion beats addition; skip unrequested abstractions, wrappers, boilerplate, and docstrings on untouched code.
5. **Best code on pass 1**: Grep callers and tests (`define_search`/`rg`) before editing so fixes solve the shared root cause once without retry loops. Never trade away readability, edge cases, trust-boundary validation, error handling, security, or targeted tests.
6. **Compact replies**: Skip preambles, task restatements, and post-edit diff recaps. Cite `file:line`. End with verified checks and skipped/risk notes in 1-2 lines.
7. **Lean subagents**: Delegate only independent multi-step work; pass `file:line` pointers, never paste large file contents.
