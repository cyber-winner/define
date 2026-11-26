# Contributing to DEFINE

Keep changes lean, fast, dependency-free at runtime, and tested across languages.

## Repository Layout

- `lib/` — Shared JS core (`config.js`, `instructions.js`, `symbols.js`, `repomap.js`, `condense.js`, `telemetry.js`)
- `native/define-fast/` — Zero-crate Rust condenser & line-counter CLI
- `native/define-go/` — Stdlib `go/parser` Go AST batch/single extractor
- `native/define_py/` — Stdlib `ast` Python batch/single extractor
- `mcp/define-mcp.js` — Zero-dependency stdio MCP server
- `hooks/` — Cross-host lifecycle handlers (`SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `PreCompact`, `SubagentStart`, `Stop`)
- `bin/define.js` — Multi-agent installer and CLI wrapper
- `scripts/eval.js` — Offline & live A/B token/correctness evaluation suite
- `skills/` & `commands/` — Progressive-disclosure skills and slash commands

## Local Checks

```bash
npm run build:native   # Optional: compiles Rust & Go helpers into bin/native/
npm run check          # Validates JSON manifests, skills/commands, and rule parity
npm test               # Runs Node tests
npm run test:rust      # Runs Rust tests
npm run test:go        # Runs Go AST tests in native/define-go
npm run test:py        # Runs Python AST tests
npm run eval           # Runs A/B token & correctness evals
npm run bench          # Runs local micro-benchmark
```

Note: `test:go` runs inside `native/define-go`: `(cd native/define-go && go test ./...)`.

## Rules Sync

`AGENTS.md`, `rules/AGENTS.md`, and `.github/copilot-instructions.md` must stay byte-identical. `npm run check` enforces this in CI.
