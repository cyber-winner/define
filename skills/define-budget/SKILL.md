---
name: define-budget
description: >
  Check DEFINE token-savings stats, tighten context hygiene, and optimize slow
  or noisy commands and subagent prompts.
---

# /define-budget

Inspect and reduce context overhead in the active workspace:

1. Check `/define stats` (or state stats) to review blocked unbounded reads and estimated tokens saved.
2. Replace verbose commands with `define_run` or quiet flags (`--no-pager`, `-q`, `--stat`, `--tb=short`, `-n 20`).
3. Ensure `.antigravityignore` / `.gitignore` / `.claudeignore` / `.geminiignore` exclude build artifacts, datasets, logs, and vendored code.
4. Keep `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, and always-on rules concise; move heavy reference docs into on-demand skills.
