# define

**Polyglot, token-lean, best-code plugin for Claude Code, Codex, Antigravity, Gemini CLI, GitHub Copilot CLI, Cursor, OpenCode, Windsurf, and Cline.**

**define** cuts token waste across the whole workflow without trading away accuracy, edge cases, or tests—combining **Node.js**, **Rust**, **Go**, **Python**, and **TypeScript** where each language performs best, while always working zero-setup from a plain GitHub clone.

## Install from GitHub

**Auto-install across all detected CLIs (plus compile optional Rust/Go accelerators):**
```bash
git clone https://github.com/cyber-winner/define && node define/bin/define.js install
```

Or install natively per agent directly from GitHub:

- **Claude Code**: `/plugin marketplace add cyber-winner/define` → `/plugin install define@define`
- **Codex**: `codex plugin marketplace add cyber-winner/define && codex plugin add define@define` *(trust hooks in `/hooks`)*
- **Antigravity**: `agy plugin install https://github.com/cyber-winner/define` *(or install the zero-warning `define-antigravity.zip` attached to Releases)*
- **Gemini CLI**: `gemini extensions install https://github.com/cyber-winner/define && node ~/.gemini/extensions/define/scripts/install-gemini-hooks.js`
- **GitHub Copilot CLI**: `copilot plugin marketplace add cyber-winner/define && copilot plugin install define@define`
- **Cursor / OpenCode / Windsurf / Cline / Zed**: see [INSTALL.md](INSTALL.md).

## Polyglot Architecture

| Layer | Language / Runtime | Role | Fallback |
|---|---|---|---|
| **MCP & Hook Orchestrator** | Node.js >= 18 (`mcp/`, `hooks/`, `lib/`) | Cross-host MCP stdio server & lifecycle hooks | Always available |
| **Fast Condenser & State-Machine Lexer AST** | Rust (`native/define-fast`) | ~2ms test/diff condensing, line counting, & comment/string-aware AST for Rust/C/C++/Java/Kotlin/C#/PHP/Swift/Ruby/JS/TS | [lib/condense.js](lib/condense.js) & regex |
| **Go AST Extractor** | Go stdlib `go/parser` (`native/define-go`) | Exact Go symbols, method receivers, structs, & `go.mod` imports (batch + single) | Regex in [lib/symbols.js](lib/symbols.js) |
| **Python AST Extractor** | Python `ast` (`native/define_py`) | Exact Python decorators, `async def`, `end_lineno`, & relative imports (batched) | Regex in [lib/symbols.js](lib/symbols.js) |
| **TypeScript AST** | Workspace `typescript` API | Exact `.ts`/`.tsx`/`.js` AST symbol spans when installed in repo | Rust lexer / regex |

## Core Capabilities

1. **Zero-dep MCP server (`mcp/define-mcp.js`)**: `define_map`, `define_outline`, `define_slice`, `define_search`, `define_run`.
2. **Persistent Repo Map + Centrality Graph + Ignore Hygiene (`/define-map`)**:
   - Generates `.define/map.md` + incremental `.define/map.json` (`mtime`/`size` cache), dependency hubs (`importedBy`), linked test files, and `ignoreGaps` checks (`--fix-ignore`).
   - Reused and incrementally refreshed automatically on future `SessionStart` turns so the AI never re-learns the repo structure.
3. **Lifecycle Guardrails, Rewriting, Compaction Handoff & Telemetry (`hooks/`)**:
   - `PreToolUse` / `BeforeTool`: blocks unbounded reads of lockfiles, minified assets, and large files (embedding the file's symbol outline in the denial), guards unbounded `find`/`cat`, safely paginates bare `git log`/`git diff`, and auto-condenses tests in `strict` mode (or `DEFINE_AUTO_CONDENSE=1`).
   - `PreCompact` + `SessionStart`: saves modified files and last error across context compaction so compacted sessions don't re-read files.
   - `PostToolUse` + `Stop` + `/define stats`: tracks real session transcript telemetry (`apiTurns`, `apiInputTokens`, `cacheHit%`, `apiOutputTokens`, `defineTools` ratio) alongside guardrail savings across Claude Code, Codex, and Antigravity.
4. **Modes & Skills**: `/define [strict|balanced|light|off|stats|default <mode>]`, `/define-map`, `/define-slice`, `/define-budget`, `/define-audit`, `/define-help`.

## Verify locally

```bash
npm run build:native   # Compile optional Rust & Go helpers into bin/native/
npm run check          # Validate manifests, skills/commands, and rule parity
npm test               # Run Node tests
npm run test:rust      # Run Rust condenser & lexer AST tests
npm run test:go        # Run Go AST unit tests
npm run test:py        # Run Python AST unit tests
npm run eval           # Run 10-case A/B token + correctness eval suite
npm run bench          # Run micro byte/token savings benchmark
```

## License

[MIT](LICENSE)
