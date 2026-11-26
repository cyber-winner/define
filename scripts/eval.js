#!/usr/bin/env node
'use strict';

// Offline + optional live A/B evaluation suite for DEFINE.
// Measures token reduction AND correctness across 10 realistic polyglot tasks.

const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('node:assert/strict');
const { spawnSync } = require('child_process');
const { getOutline, readSlice, searchCode } = require('../lib/symbols');
const { syncRepoMap, getPersistentMap } = require('../lib/repomap');
const { condenseOutput } = require('../lib/condense');
const { buildHandoffSummary, saveHandoff, consumeHandoff } = require('../lib/telemetry');

function estTok(str) {
  return Math.ceil(Buffer.byteLength(String(str || ''), 'utf8') / 4);
}

function makeTempWorkspace(setupFn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'define-eval-'));
  setupFn(dir);
  return dir;
}

const CASES = [
  {
    name: 'polyglot-hub-discovery',
    run(dir) {
      fs.mkdirSync(path.join(dir, 'src', 'core'), { recursive: true });
      fs.mkdirSync(path.join(dir, 'tests'), { recursive: true });
      fs.mkdirSync(path.join(dir, 'services'), { recursive: true });
      fs.mkdirSync(path.join(dir, 'worker'), { recursive: true });

      const corePad = Array.from({ length: 180 }, (_, i) => `// doc ${i}`).join('\n');
      fs.writeFileSync(
        path.join(dir, 'src', 'core', 'validate.js'),
        `${corePad}\nexport function sanitizeEmail(v) {\n  return String(v || '').trim().toLowerCase();\n}\n`
      );
      fs.writeFileSync(
        path.join(dir, 'src', 'api.js'),
        "const { sanitizeEmail } = require('./core/validate');\nexport function signup(e) { return sanitizeEmail(e); }\n"
      );
      fs.writeFileSync(
        path.join(dir, 'src', 'admin.js'),
        "const { sanitizeEmail } = require('./core/validate');\nexport function invite(e) { return sanitizeEmail(e); }\n"
      );
      fs.writeFileSync(
        path.join(dir, 'tests', 'validate.test.js'),
        "const { sanitizeEmail } = require('../src/core/validate');\n// test sanitizeEmail\n"
      );
      fs.writeFileSync(
        path.join(dir, 'services', 'billing.py'),
        'from dataclasses import dataclass\n\n@dataclass\nclass Invoice:\n    amount: int\n\ndef charge(inv):\n    return inv.amount\n'
      );
      fs.writeFileSync(
        path.join(dir, 'worker', 'main.go'),
        'package main\n\nimport "fmt"\n\ntype Job struct{ ID int }\n\nfunc Run(j Job) { fmt.Println(j.ID) }\n'
      );

      let baselineText = '';
      for (const rel of ['src/core/validate.js', 'src/api.js', 'src/admin.js', 'tests/validate.test.js', 'services/billing.py', 'worker/main.go']) {
        baselineText += fs.readFileSync(path.join(dir, rel), 'utf8');
      }

      const synced = syncRepoMap(dir);
      const mapView = getPersistentMap(dir, { query: 'sanitizeEmail' });
      const slice = readSlice('src/core/validate.js', { root: dir, symbol: 'sanitizeEmail' });
      const defineText = mapView + '\n' + slice.formatted;

      assert.equal(synced.data.files['src/core/validate.js'].importedBy, 3);
      assert.equal(synced.data.files['src/core/validate.js'].testFile, 'tests/validate.test.js');
      assert.match(mapView, /hubs: src\/core\/validate\.js\(3\)/);
      assert.match(slice.formatted, /trim\(\)\.toLowerCase\(\)/);
      assert.ok(synced.data.files['services/billing.py'].symbols.some((s) => s.name === 'charge'));
      assert.ok(synced.data.files['worker/main.go'].symbols.some((s) => s.name === 'Run'));

      return { baselineTok: estTok(baselineText), defineTok: estTok(defineText), passed: true };
    },
  },
  {
    name: 'large-file-surgical-edit',
    run(dir) {
      const lines = Array.from({ length: 680 }, (_, i) => `export function helper_${i}(x) { return x + ${i}; }`);
      lines.push('export function parseTokenBudget(raw, fallback = 2000) {');
      lines.push('  const n = Number(raw);');
      lines.push('  return Number.isFinite(n) && n > 0 ? n : fallback;');
      lines.push('}');
      const file = path.join(dir, 'budget.js');
      fs.writeFileSync(file, lines.join('\n'), 'utf8');

      const baselineText = fs.readFileSync(file, 'utf8');
      const outline = getOutline('budget.js', { root: dir, maxSymbols: 30 });
      const hits = searchCode('parseTokenBudget', { root: dir });
      const slice = readSlice('budget.js', { root: dir, symbol: 'parseTokenBudget' });
      const defineText = outline.formatted + '\n' + hits + '\n' + slice.formatted;

      assert.match(slice.formatted, /Number\.isFinite\(n\)/);
      assert.ok(slice.endLine - slice.startLine <= 5);

      return { baselineTok: estTok(baselineText), defineTok: estTok(defineText), passed: true };
    },
  },
  {
    name: 'noisy-test-failure-triage',
    run() {
      const lines = [];
      for (let i = 1; i <= 240; i++) lines.push(`PASS tests/module_${i}.test.js (${i} ms)`);
      lines.push('FAIL tests/auth.test.js');
      lines.push('AssertionError: expected status 403 to equal 200');
      lines.push('    at Object.<anonymous> (tests/auth.test.js:58:12)');
      lines.push('Tests: 1 failed, 240 passed, 241 total');
      const rawLog = lines.join('\n');

      const condensed = condenseOutput(rawLog, { command: 'npm test', exitCode: 1 });
      assert.match(condensed.text, /FAIL tests\/auth\.test\.js/);
      assert.match(condensed.text, /expected status 403 to equal 200/);
      assert.doesNotMatch(condensed.text, /PASS tests\/module_100/);

      return { baselineTok: estTok(rawLog), defineTok: estTok(condensed.text), passed: true };
    },
  },
  {
    name: 'caller-impact-check',
    run(dir) {
      fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
      const pad = Array.from({ length: 120 }, (_, i) => `const _unused_${i} = ${i};`).join('\n');
      fs.writeFileSync(path.join(dir, 'src', 'fmt.js'), `${pad}\nexport function formatPrice(cents) { return '$' + (cents / 100).toFixed(2); }\n`);
      fs.writeFileSync(path.join(dir, 'src', 'cart.js'), `${pad}\nimport { formatPrice } from './fmt';\nexport const line = formatPrice(500);\n`);
      fs.writeFileSync(path.join(dir, 'src', 'receipt.js'), `${pad}\nimport { formatPrice } from './fmt';\nexport const total = formatPrice(999);\n`);

      let baselineText = '';
      for (const f of ['fmt.js', 'cart.js', 'receipt.js']) {
        baselineText += fs.readFileSync(path.join(dir, 'src', f), 'utf8');
      }
      const hits = searchCode('formatPrice', { root: dir });
      assert.match(hits, /src\/fmt\.js/);
      assert.match(hits, /src\/cart\.js/);
      assert.match(hits, /src\/receipt\.js/);

      return { baselineTok: estTok(baselineText), defineTok: estTok(hits), passed: true };
    },
  },
  {
    name: 'rust-service-ast-slice',
    run(dir) {
      const pad = Array.from({ length: 140 }, (_, i) => `pub fn noop_${i}() -> i32 { ${i} }`).join('\n');
      const src = `${pad}\n#[inline]\npub async fn verify_sig(\n    key: &str,\n) -> bool {\n    let fake = "}";\n    !key.is_empty() && fake == "}"\n}\n`;
      fs.writeFileSync(path.join(dir, 'auth.rs'), src);

      const slice = readSlice('auth.rs', { root: dir, symbol: 'verify_sig' });
      assert.match(slice.formatted, /#!\[inline\]|#\[inline\]/);
      assert.match(slice.formatted, /!key\.is_empty\(\)/);
      return { baselineTok: estTok(src), defineTok: estTok(slice.formatted), passed: true };
    },
  },
  {
    name: 'python-fastapi-decorator-slice',
    run(dir) {
      const pad = Array.from({ length: 120 }, (_, i) => `def helper_${i}():\n    return ${i}`).join('\n');
      const src = `${pad}\n\n@router.get("/items")\nasync def list_items(limit: int = 20):\n    return {"limit": limit}\n`;
      fs.writeFileSync(path.join(dir, 'routes.py'), src);

      const slice = readSlice('routes.py', { root: dir, symbol: 'list_items' });
      assert.match(slice.formatted, /@router\.get\("\/items"\)/);
      assert.match(slice.formatted, /async def list_items/);
      return { baselineTok: estTok(src), defineTok: estTok(slice.formatted), passed: true };
    },
  },
  {
    name: 'go-receiver-method-slice',
    run(dir) {
      const pad = Array.from({ length: 120 }, (_, i) => `func helper${i}() int { return ${i} }`).join('\n');
      const src = `package srv\n${pad}\ntype Store struct{}\nfunc (s *Store) Fetch(id int) int {\n\treturn id * 2\n}\n`;
      fs.writeFileSync(path.join(dir, 'store.go'), src);

      const slice = readSlice('store.go', { root: dir, symbol: 'Fetch' });
      assert.match(slice.formatted, /func \(s \*Store\) Fetch/);
      assert.match(slice.formatted, /return id \* 2/);
      return { baselineTok: estTok(src), defineTok: estTok(slice.formatted), passed: true };
    },
  },
  {
    name: 'c-header-include-graph',
    run(dir) {
      const pad = Array.from({ length: 100 }, (_, i) => `static int nop_${i}(void) { return ${i}; }`).join('\n');
      fs.writeFileSync(path.join(dir, 'hash.h'), `${pad}\nstruct HashCtx { int seed; };\n`);
      fs.writeFileSync(path.join(dir, 'hash.c'), `#include "hash.h"\n${pad}\nint compute_hash(int x) {\n  return x ^ 0x5f;\n}\n`);

      const synced = syncRepoMap(dir);
      const slice = readSlice('hash.c', { root: dir, symbol: 'compute_hash' });
      assert.equal(synced.data.files['hash.h'].importedBy, 1);
      assert.match(slice.formatted, /0x5f/);
      const base = fs.readFileSync(path.join(dir, 'hash.h'), 'utf8') + fs.readFileSync(path.join(dir, 'hash.c'), 'utf8');
      return { baselineTok: estTok(base), defineTok: estTok(slice.formatted), passed: true };
    },
  },
  {
    name: 'git-diff-lockfile-condense',
    run() {
      const lockDiff = Array.from({ length: 600 }, (_, i) => `+  "pkg-${i}": "1.0.${i}"`).join('\n');
      const raw = `diff --git a/package-lock.json b/package-lock.json\nindex 111..222 100644\n${lockDiff}\ndiff --git a/src/index.js b/src/index.js\n@@ -1 +1 @@\n-const port = 3000;\n+const port = 8080;\n`;
      const out = condenseOutput(raw, { command: 'git diff', exitCode: 0 });
      assert.match(out.text, /package-lock\.json \[generated\/lockfile hunk omitted\]/);
      assert.match(out.text, /\+const port = 8080;/);
      assert.doesNotMatch(out.text, /pkg-500/);
      return { baselineTok: estTok(raw), defineTok: estTok(out.text), passed: true };
    },
  },
  {
    name: 'compact-handoff-continuity',
    run(dir) {
      const stateDir = path.join(dir, 'state');
      const transcript = path.join(dir, 't.jsonl');
      const bigHistory = Array.from({ length: 120 }, (_, i) =>
        JSON.stringify({ message: { usage: { input_tokens: 150 }, content: [{ type: 'tool_use', name: 'Read', input: { file_path: `f${i}.js` } }] } })
      );
      bigHistory.push(JSON.stringify({ message: { content: [{ type: 'tool_use', name: 'Edit', input: { file_path: 'src/critical.js' } }] } }));
      fs.writeFileSync(transcript, bigHistory.join('\n') + '\n');

      const summary = buildHandoffSummary({ mode: 'balanced', projectRoot: dir, transcriptPath: transcript });
      saveHandoff('claude', dir, summary, { DEFINE_STATE_DIR: stateDir });
      const restored = consumeHandoff('claude', dir, { DEFINE_STATE_DIR: stateDir });

      assert.match(restored, /COMPACT HANDOFF/);
      assert.match(restored, /src\/critical\.js/);
      return { baselineTok: estTok(bigHistory.join('\n')), defineTok: estTok(restored), passed: true };
    },
  },
];

function runOffline() {
  let totalBase = 0;
  let totalDefine = 0;
  let passed = 0;
  const rows = [];

  for (const c of CASES) {
    const dir = makeTempWorkspace(() => {});
    try {
      const res = c.run(dir);
      totalBase += res.baselineTok;
      totalDefine += res.defineTok;
      if (res.passed) passed++;
      const pct = Math.round(((res.baselineTok - res.defineTok) / res.baselineTok) * 100);
      rows.push(`  ✔ ${c.name}: ${res.baselineTok} -> ${res.defineTok} tok (-${pct}%)`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  const totalPct = Math.round(((totalBase - totalDefine) / totalBase) * 100);
  process.stdout.write(
    [
      `DEFINE Eval Suite (${passed}/${CASES.length} passed)`,
      ...rows,
      `Total: ${totalBase} -> ${totalDefine} tok (-${totalPct}%)`,
    ].join('\n') + '\n'
  );

  if (passed !== CASES.length) process.exit(1);
}

function runLiveSmoke(agent, model) {
  const cli = agent || 'claude';
  const dir = makeTempWorkspace((d) => {
    fs.writeFileSync(path.join(d, 'math.js'), 'export function add(a, b) { return a - b; }\n');
  });
  try {
    const prompt = 'Fix the bug in math.js so add returns a + b. Reply in 1 line.';
    let args;
    if (cli === 'codex') {
      args = ['exec', '--skip-git-repo-check', '--json'];
      if (model) args.push('-m', model);
      args.push(prompt);
    } else {
      args = ['-p', prompt, '--output-format', 'json'];
      if (model) args.push('--model', model);
    }
    const res = spawnSync(cli, args, { cwd: dir, encoding: 'utf8', timeout: 45000 });
    process.stdout.write(`Live ${cli} exit=${res.status}\n${(res.stdout || res.stderr || '').slice(0, 600)}\n`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv.includes('--live')) {
  const agentIdx = process.argv.indexOf('--agent');
  const modelIdx = process.argv.indexOf('--model');
  runLiveSmoke(agentIdx >= 0 ? process.argv[agentIdx + 1] : 'claude', modelIdx >= 0 ? process.argv[modelIdx + 1] : '');
} else {
  runOffline();
}
