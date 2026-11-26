# Contributing to DEFINE

Keep changes lean, fast, zero-dependency, and covered by tests.

## Repository Layout

- `lib/` — Core logic shared by hooks and MCP (`config.js`, `instructions.js`, `symbols.js`, `condense.js`)
- `mcp/define-mcp.js` — Zero-dependency stdio MCP server (`define_map`, `define_outline`, `define_slice`, `define_search`, `define_run`)
- `hooks/` — Cross-host lifecycle handlers (`define-session.js`, `define-prompt.js`, `define-pretool.js`, `define-posttool.js`, `define-subagent.js`)
- `skills/` & `commands/` — Progressive-disclosure skills and host slash commands
- `.claude-plugin/`, `.codex-plugin/`, `.agents/plugins/`, `.github/plugin/`, `plugin.json`, `gemini-extension.json` — Thin host plugin adapters

## Local Checks

```bash
npm run check   # Validates JSON manifests, skills/commands, and rule parity
npm test        # Runs unit, hook contract, and MCP stdio protocol tests
npm run bench   # Measures outline/slice/condense token savings on this repo
```

If Antigravity or Claude Code CLIs are installed, also verify:

```bash
agy plugin validate .
claude plugin validate .
claude plugin validate .claude-plugin/plugin.json
```

## Rules Sync

`AGENTS.md`, `rules/AGENTS.md`, and `.github/copilot-instructions.md` must stay byte-identical. `npm run check` enforces this in CI.
