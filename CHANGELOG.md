# Changelog

## v1.1.0 — 2026-11-26

Polyglot acceleration, AST backends, dependency-graph ranking, compaction handoff, telemetry, and evals:

- **Rust native helper (`native/define-fast`)**: zero-crate stdlib binary (`define-fast`) for ~2ms command condensing and line counting, compiled via `npm run build:native` with transparent JS fallback.
- **Go AST helper (`native/define-go`)**: Go stdlib `go/parser` + `go/ast` single-file and batch symbol/import extractor (`define-go`), plus `go.mod` internal package resolution.
- **Python AST extractor (`native/define_py/ast_extract.py`)**: stdlib `ast` single-file and batch extractor preserving decorators, `async def`, `end_lineno`, and relative imports.
- **TypeScript AST + multi-language imports (`lib/symbols.js`, `lib/repomap.js`)**: optional workspace `typescript` AST support, Rust/C/C++/Go/Python/JS import resolution, graph centrality (`importedBy` hubs), and paired test-file linking.
- **Lossless compaction & real telemetry (`hooks/define-compact.js`, `hooks/define-stop.js`, `lib/telemetry.js`)**: `PreCompact` handoff restored on compacted `SessionStart`, plus real transcript token/cache telemetry in `/define stats`.
- **Safe `PreToolUse` command rewriting**: auto-paginates bare `git log`/`git diff` and auto-condenses tests/diffs in `strict` mode (or `DEFINE_AUTO_CONDENSE=1`) across Claude Code, Antigravity, Gemini CLI, and Copilot CLI.
- **Unified CLI & A/B eval suite (`bin/define.js`, `scripts/eval.js`)**: `define install` cross-CLI installer and 4-case offline/live A/B benchmark (`npm run eval`).

## v1.0.2 — 2026-11-26

- Added persistent whole-repository mapping (`/define-map`, `define_map({ save: true })`, `node scripts/map.js` / `define-map`): writes `.define/map.md` + incremental `.define/map.json` cache so future sessions automatically reuse and incrementally refresh the codebase map without re-exploring.
- Fixed Windows CRLF line handling in `lib/condense.js` (`stripAnsiAndSpinners`).

## v1.0.1 — 2026-11-26

- Sharpened core rules and skill guidance to enforce shortest, highest-quality solutions alongside minimal token usage.
- Fixed Windows shell invocation (`shell: true`) in `define_run` and `scripts/condense.js`.

## v1.0.0 — 2026-11-26

Initial open-source release of **define**.
