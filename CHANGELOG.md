# Changelog

## v1.0.1 — 2026-11-26

- Sharpened core rules and skill guidance to enforce shortest, highest-quality solutions alongside minimal token usage (reuse repo helpers/stdlib first, minimal complete diffs, pass-1 correctness without sacrificing edge cases, validation, security, or tests).
- Fixed Windows shell invocation (`shell: true`) in `define_run` (`mcp/define-mcp.js`) and `scripts/condense.js` so `cmd.exe` handles arguments and quoted strings reliably.

## v1.0.0 — 2026-11-26

Initial open-source release of **define**:

- Zero-dependency stdio MCP server (`mcp/define-mcp.js`) exposing `define_map`, `define_outline`, `define_slice`, `define_search`, and `define_run`.
- Cross-platform lifecycle hooks (`SessionStart`, `UserPromptSubmit`/`BeforeAgent`, `PreToolUse`/`BeforeTool`, `PostToolUse`/`AfterTool`, `SubagentStart`) supporting Claude Code, Codex, Antigravity, Gemini CLI, and GitHub Copilot CLI.
- Four session modes (`strict`, `balanced`, `light`, `off`) plus `/define stats` and `/define default <mode>`.
- Six progressive-disclosure skills and slash commands (`define`, `define-map`, `define-slice`, `define-budget`, `define-audit`, `define-help`).
- Full manifest adapters for direct GitHub plugin installation across all five agents.
