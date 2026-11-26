# define

Token-lean, peak-efficiency plugin for **Claude Code**, **Codex**, **Antigravity**, **Gemini CLI**, and **GitHub Copilot CLI**.

## How it cuts tokens without cutting quality

1. **Zero-dep MCP server (`mcp/define-mcp.js`)**:
   - `define_map`: compact codebase symbol map within a character budget.
   - `define_outline`: file symbol skeleton with exact `start-end` line ranges (~90% fewer tokens than reading full files).
   - `define_slice`: reads only a named symbol or bounded line range.
   - `define_search`: grouped, capped (`max_matches`) regex/text search with trimmed snippets.
   - `define_run`: runs commands/tests/diffs and condenses ANSI/spinners/passing noise while keeping all errors and exit codes.
2. **Smart Lifecycle Hooks (`hooks/`)**:
   - `SessionStart`: injects ~220-token ruleset + compact 1-screen repo map once per session.
   - `PreToolUse` / `BeforeTool`: blocks unbounded reads of lockfiles, minified assets, and huge files (attaching the file's symbol outline in the denial so the next read is surgical), plus guards unbounded `find` / `cat <large-file>`.
   - `PostToolUse` / `AfterTool`: tracks estimated tokens saved and nudges once on noisy outputs.
   - `SubagentStart`: keeps spawned subagents surgical and citation-only.
   - `UserPromptSubmit` / `BeforeAgent`: handles `/define [strict|balanced|light|off|stats|default <mode>]` with zero per-turn overhead on normal prompts.
3. **Portable Rules, Skills & Commands**:
   - `/define`, `/define-map`, `/define-slice`, `/define-budget`, `/define-audit`, `/define-help`.

## Modes

| Mode | Unbounded read guard | Shell guard | Output style |
|------|----------------------|-------------|--------------|
| `strict` | Blocks >250 lines (with outline) | Blocks `cat` >220 lines, `find`, raw `grep -r` | Ultra-terse bullets/code |
| `balanced` *(default)* | Blocks >600 lines & lockfiles; tips >250 lines | Blocks `cat` >450 lines & unbounded `find` | Concise, complete |
| `light` | Non-blocking tips only | Non-blocking | Concise |
| `off` | Disabled | Disabled | Default host behavior |

See [INSTALL.md](INSTALL.md) for per-agent installation and verification commands.
