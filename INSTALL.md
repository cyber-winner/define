# Install

Requires Node.js >= 18 on `PATH`. Zero npm dependencies.

## Antigravity

```bash
agy plugin install /path/to/DEFINE
```

Loads root `plugin.json`, `hooks.json`, `mcp_config.json`, `rules/AGENTS.md`, and `skills/`.

## Claude Code

```text
/plugin marketplace add /path/to/DEFINE
/plugin install define@define
```

Loads `.claude-plugin/plugin.json`, `.mcp.json`, `hooks/claude-codex-hooks.json`, `commands/`, and `skills/`.

## Codex

```bash
codex plugin marketplace add /path/to/DEFINE
codex plugin add define@define
```

Open `/hooks` in Codex to trust the lifecycle hooks, then start a new thread.

## Gemini CLI

```bash
gemini extensions install /path/to/DEFINE
node /path/to/DEFINE/scripts/install-gemini-hooks.js
```

Loads `gemini-extension.json`, `AGENTS.md`, `commands/*.toml`, `skills/`, and the `define` MCP server (`define_map`, `define_outline`, `define_slice`, `define_search`, `define_run`). Running `install-gemini-hooks.js` also registers `BeforeTool` / `AfterTool` / `BeforeAgent` / `SessionStart` hooks for Gemini CLI without conflicting with Claude Code's `hooks/hooks.json` convention.

## GitHub Copilot CLI (and Copilot IDE)

```bash
copilot plugin marketplace add /path/to/DEFINE
copilot plugin install define@define
```

Fallback instruction-only mode: copy `.github/copilot-instructions.md` (or `AGENTS.md`) into your project or `~/.copilot/copilot-instructions.md`.

## Verify locally

```bash
npm run check
npm test
```
