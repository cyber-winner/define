# Install

Requires Node.js >= 18 on `PATH`. Zero npm dependencies.

## Antigravity

```bash
agy plugin install https://github.com/cyber-winner/define
```

From a local clone:

```bash
agy plugin install /path/to/define
```

Loads root `plugin.json`, `hooks.json`, `mcp_config.json`, `rules/AGENTS.md`, and `skills/`.

## Claude Code

```text
/plugin marketplace add cyber-winner/define
/plugin install define@define
```

From a local clone:

```text
/plugin marketplace add /path/to/define
/plugin install define@define
```

Loads `.claude-plugin/plugin.json`, `.mcp.json`, `hooks/claude-codex-hooks.json`, `commands/`, and `skills/`.

## Codex

```bash
codex plugin marketplace add cyber-winner/define
codex plugin add define@define
```

From a local clone:

```bash
codex plugin marketplace add /path/to/define
codex plugin add define@define
```

Open `/hooks` inside Codex to trust the lifecycle hooks, then start a new thread.

## Gemini CLI

```bash
gemini extensions install https://github.com/cyber-winner/define
node ~/.gemini/extensions/define/scripts/install-gemini-hooks.js
```

Loads `gemini-extension.json`, `AGENTS.md`, `commands/*.toml`, `skills/`, and the `define` MCP server (`define_map`, `define_outline`, `define_slice`, `define_search`, `define_run`). Running `install-gemini-hooks.js` installs `hooks/gemini-hooks.json` (`SessionStart`, `BeforeAgent`, `BeforeTool`, `AfterTool`) into the installed extension directory (or `~/.gemini/settings.json`).

## GitHub Copilot CLI (and Copilot IDE)

```bash
copilot plugin marketplace add cyber-winner/define
copilot plugin install define@define
```

Instruction-only fallback (Copilot Chat / IDE / project rule): copy `.github/copilot-instructions.md` (or `AGENTS.md`) into your repository or `~/.copilot/copilot-instructions.md`.

## Cursor / OpenCode / Windsurf / Cline / Zed

- **Cursor**: copy `.cursor/rules/define.mdc` into your project's `.cursor/rules/`.
- **OpenCode**: add `"./.opencode/plugins"` to your project's `opencode.json` `"plugins"` array (or run from a checkout).
- **Windsurf**: copy `.windsurf/rules/define.md` into `.windsurf/rules/`.
- **Cline**: copy `.clinerules/define.md` into `.clinerules/` (or `~/.cline/rules/`).
- **Zed / Amp / Goose / Jules**: auto-loads `AGENTS.md` from the repository root.

## Uninstall

| Agent | Command |
|-------|---------|
| Antigravity | `agy plugin uninstall define` |
| Claude Code | `/plugin uninstall define@define` |
| Codex | `codex plugin remove define@define` |
| Gemini CLI | `gemini extensions uninstall define` |
| Copilot CLI | `copilot plugin uninstall define@define` |
