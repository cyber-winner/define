#!/usr/bin/env node
'use strict';

// Offline + optional live A/B evaluation suite for DEFINE.
// Measures token reduction AND correctness across realistic multi-language tasks.

const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('node:assert/strict');
const { spawnSync } = require('child_process');
const { getOutline, readSlice, searchCode } = require('../lib/symbols');
const { syncRepoMap, getPersistentMap } = require('../lib/repomap');
const { condenseOutput } = require('../lib/condense');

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
    desc: 'Locate shared validator hub + paired test across TS/Python/Go repo without full-file reads',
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

      // Baseline: read all source files to understand structure
      let baselineText = '';
      for (const rel of ['src/core/validate.js', 'src/api.js', 'src/admin.js', 'tests/validate.test.js', 'services/billing.py', 'worker/main.go']) {
        baselineText += fs.readFileSync(path.join(dir, rel), 'utf8');
      }

      // Define: persistent map + surgical slice on hub symbol
      const synced = syncRepoMap(dir);
      const mapView = getPersistentMap(dir, { query: 'sanitizeEmail' });
      const slice = readSlice('src/core/validate.js', { root: dir, symbol: 'sanitizeEmail' });
      const defineText = mapView + '\n' + slice.formatted;

      // Correctness assertions: identifies hub count, paired test, Python/Go AST symbols, and target body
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
    desc: 'Inspect 700-line file via outline+slice instead of full read',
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
    desc: 'Condense 250-line test log while preserving exact failing assertion + stack',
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
      assert.match(condensed.text, /tests\/auth\.test\.js:58:12/);
      assert.doesNotMatch(condensed.text, /PASS tests\/module_100/);

      return { baselineTok: estTok(rawLog), defineTok: estTok(condensed.text), passed: true };
    },
  },
  {
    name: 'caller-impact-check',
    desc: 'Find all callers of a renamed function via define_search before editing',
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

function runLiveSmoke(agent) {
  const cli = agent || 'claude';
  const dir = makeTempWorkspace((d) => {
    fs.writeFileSync(path.join(d, 'math.js'), 'export function add(a, b) { return a - b; }\n');
  });
  try {
    const prompt = 'Fix the bug in math.js so add returns a + b. Reply in 1 line.';
    const args = cli === 'codex' ? ['exec', prompt] : ['-p', prompt];
    const res = spawnSync(cli, args, { cwd: dir, encoding: 'utf8', timeout: 45000 });
    process.stdout.write(`Live ${cli} exit=${res.status}\n${(res.stdout || '').slice(0, 400)}\n`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv.includes('--live')) {
  const idx = process.argv.indexOf('--agent');
  runLiveSmoke(idx >= 0 ? process.argv[idx + 1] : 'claude');
} else {
  runOffline();
}
