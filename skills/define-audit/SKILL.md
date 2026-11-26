---
name: define-audit
description: >
  Audit a repository's agent config, rules, MCP tools, and scripts for token
  bloat and context traps without changing code.
---

# /define-audit

Audit the workspace for sources of avoidable agent token burn (read-only):

1. Check instruction files (`AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `.github/copilot-instructions.md`, `.cursor/rules/`, `.agents/rules/`) for bloated or duplicated prose.
2. Check ignore files (`.gitignore`, `.claudeignore`, `.geminiignore`, `.antigravityignore`) for exposed `dist/`, logs, large fixtures, or lockfiles.
3. Check `define_map` for oversized monolith files (>500 lines) lacking modular boundaries, and check `package.json` / test scripts for noisy non-quiet defaults.
4. Report ranked findings (`file:line`, token impact, smallest fix). Change no code.
