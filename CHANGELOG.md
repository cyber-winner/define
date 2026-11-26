# Changelog

## v1.2.0 — 2026-11-26

- **Rust state-machine lexer AST (`native/define-fast/src/ast.rs`)**: zero-crate comment/string/brace-aware AST & import parser (`ast`, `ast-batch`) for Rust, JS/TS, C/C++, Java, Kotlin, C#, PHP, Swift, and Ruby, integrated into `lib/symbols.js` and `lib/repomap.js`.
- **Live Antigravity stats & `Stop` telemetry**: `hooks/define-posttool.js` records `toolCallsObserved` on Antigravity while returning `{}`, and `hooks.json` wires `Stop` to `hooks/define-stop.js`.
- **Ignore-file hygiene (`detectIgnoreGaps` / `applyIgnoreFixes`)**: detects unignored heavy dirs (`dist/`, `target/`, `node_modules/`, etc.) during `/define-map` and fixes them via `node scripts/map.js --fix-ignore`.
- **Expanded 10-case A/B eval suite (`scripts/eval.js`)** + improved `--live` flags (`--agent`, `--model`).
- **Editor adapters**: `.cursor/rules/define.mdc`, `.windsurf/rules/define.md`, `.clinerules/define.md`, `.opencode/plugins/define.mjs`, plus `bin/define.js` Claude update fix.
- **Release automation (`.github/workflows/release.yml`, `scripts/package-agy.js`)**: cross-OS prebuilt native binaries (`linux-x64`, `macos-arm64`, `windows-x64`), clean `define-antigravity.zip`, and `NPM_TOKEN`-gated npm publish.

## v1.1.0 — 2026-11-26

- Polyglot Rust condenser (`define-fast`), Go `go/parser` AST (`define-go`), Python `ast` batch/single extractor (`ast_extract.py`), TypeScript compiler AST, dependency-graph hub centrality, `PreCompact` handoff, transcript telemetry, safe `PreToolUse` command rewriting, `bin/define.js`, and offline/live evals.

## v1.0.2 — 2026-11-26

- Persistent incremental repository mapping (`/define-map` -> `.define/map.md` + `.define/map.json`) and Windows CRLF condenser fix.

## v1.0.1 — 2026-11-26

- Shortest-best-code discipline and Windows `shell: true` fix for `define_run`.

## v1.0.0 — 2026-11-26

- Initial open-source release.
