# define

**Zero-dependency token-efficiency plugin for Claude Code, Codex, Antigravity, Gemini CLI, and GitHub Copilot CLI.**

AI coding agents burn most of their context window on blind full-file reads, noisy test/build logs, lockfiles, bloated boilerplate, and retry loops from missed callers. **define** fixes both the **plumbing** and the **coding discipline** so agents produce the **shortest, best code** with **minimal tokens**.

## Install from GitHub

**Claude Code** (two prompts):
```text
/plugin marketplace add cyber-winner/define
```
```text
/plugin install define@define
```

**Codex**:
```bash
codex plugin marketplace add cyber-winner/define
codex plugin add define@define
```
*(Open `/hooks` in Codex once to trust the lifecycle hooks, then start a new thread.)*

**Antigravity**:
```bash
agy plugin install https://github.com/cyber-winner/define
```

**Gemini CLI**:
```bash
gemini extensions install https://github.com/cyber-winner/define
node ~/.gemini/extensions/define/scripts/install-gemini-hooks.js
```

**GitHub Copilot CLI**:
```bash
copilot plugin marketplace add cyber-winner/define
copilot plugin install define@define
```

See [INSTALL.md](INSTALL.md) for local checkouts, fallback rule files, and uninstall commands.

## What ships inside

### 1. Zero-dependency MCP server (`mcp/define-mcp.js`)
Five small-schema tools (~350 tokens schema overhead total, zero npm dependencies, Node >= 18):

| Tool | Purpose |
|------|---------|
| `define_map` | Character-budgeted repository symbol map; auto-loads & syncs `.define/map.json`, or saves `.define/map.md` when `save=true` |
| `define_outline` | File symbol skeleton with exact `start-end` line ranges |
| `define_slice` | Read only a named symbol body or bounded line range |
| `define_search` | Grouped `rg`/Node search capped by `max_matches` and trimmed lines |
| `define_run` | Run commands/tests/diffs and condense ANSI/spinners/passing noise while keeping all errors and exit codes |

### 2. Cross-host lifecycle hooks (`hooks/`)
- `SessionStart`: injects the ~230-token protocol and a 1-screen repo symbol map once per session.
- `PreToolUse` / `BeforeTool`: blocks unbounded reads of lockfiles, minified assets, and large files (`>250` lines in `strict`, `>600` lines in `balanced`) and embeds the file's symbol outline in the denial so the next call is surgical; also blocks unbounded `find` / large `cat`.
- `PostToolUse` / `AfterTool`: records estimated token savings and nudges once (cooldown-limited) on huge unfiltered outputs.
- `SubagentStart`: injects a 2-line surgical-citation directive into spawned subagents.
- `UserPromptSubmit` / `BeforeAgent`: handles `/define` mode switching and `/define stats` with **zero** extra prompt tokens on normal turns.

### 3. Modes & Skills

Switch session intensity at any time with `/define [strict|balanced|light|off|stats|default <mode>]`:

| Mode | Unbounded read guard | Shell guard | Output style |
|------|----------------------|-------------|--------------|
| `strict` | Blocks `>250` lines (with outline) | Blocks `cat >220` lines, `find`, raw `grep -r` | Ultra-terse bullets/code |
| `balanced` *(default)* | Blocks `>600` lines & lockfiles; tips `>250` lines | Blocks `cat >450` lines & unbounded `find` | Concise, complete |
| `light` | Non-blocking tips only | Non-blocking | Concise |
| `off` | Disabled | Disabled | Default host behavior |

Skills & slash commands: `/define`, `/define-map` (persists `.define/map.md` + `.define/map.json` for instant automatic reuse in future sessions), `/define-slice`, `/define-budget`, `/define-audit`, `/define-help`.

## Verify locally

```bash
npm run check   # Validate all 16 JSON manifests, skills/commands, and rule parity
npm test        # Run unit, hook contract, and MCP stdio protocol tests
npm run bench   # Measure outline+slice and log-condenser byte/token savings
```

## License

[MIT](LICENSE)
