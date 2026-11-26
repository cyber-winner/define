---
name: define-budget
description: >
  Check DEFINE token-savings stats, tighten context hygiene, and optimize slow
  or noisy commands and subagent prompts.
---

# /define-budget

Inspect and reduce context overhead in the active workspace:

1. Check `/define stats` (or state stats) to review blocked reads, rewritten commands, and real session token/cache telemetry.
2. Replace verbose commands with `define_run` or quiet flags (`--no-pager`, `-q`, `--stat`, `--tb=short`, `-n 20`).
3. Check `.define/map.md` for `ignoreGaps` or run `node scripts/map.js --fix-ignore` so `.antigravityignore`, `.claudeignore`, and `.geminiignore` exclude heavy directories (`node_modules/`, `dist/`, `build/`, `target/`, `__pycache__/`).
4. Keep `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, and always-on rules concise; move heavy reference docs into on-demand skills.
