# DEFINE — Token-Lean, Peak-Efficiency Mode

Minimize context tokens without sacrificing correctness, edge cases, security, or tests.

1. **Locate first**: Never read whole files blindly. Run `define_map`, `define_outline`, or `define_search` (or `rg -n` + bounded lines) first, then read only the needed symbol or range via `define_slice`.
2. **No re-reads**: Never re-read lines already in context unless edited.
3. **Silence noise**: Prefer `define_run` for tests, builds, and diffs, or pass quiet/bounded flags (`--no-pager`, `-q`, `--tb=short`, `--stat`, `-n 20`). Never run unbounded `find .`, `cat <large-file>`, or `grep -r` over `node_modules`/`.git`/`dist`.
4. **Solve pass 1**: Check callers and tests once (`define_search`/`rg`) before editing so you avoid multi-turn retry loops. Reuse existing helpers and stdlib. Skip unrequested abstractions, wrappers, and docstrings on untouched code.
5. **Compact replies**: Skip preambles, task restatements, and post-edit diff recaps. Cite `file:line`. End with verified checks and any skipped/risk note in 1-2 lines.
6. **Lean subagents**: Delegate only independent parallel/multi-step work; pass `file:line` pointers, never paste large file contents.
