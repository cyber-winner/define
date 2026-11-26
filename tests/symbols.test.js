'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  buildRepoMap,
  extractOutlineFromText,
  getOutline,
  isLockOrMinified,
  readSlice,
  searchCode,
} = require('../lib/symbols');
const { applyIgnoreFixes, detectIgnoreGaps, getPersistentMap, syncRepoMap } = require('../lib/repomap');

test('extractOutlineFromText extracts JS functions, classes, and exact line spans', () => {
  const src = [
    'import fs from "fs";',
    '',
    'export function alpha(a, b) {',
    '  if (a > b) {',
    '    return a;',
    '  }',
    '  return b;',
    '}',
    '',
    'export class Runner {',
    '  run(x) {',
    '    return x + 1;',
    '  }',
    '}',
  ].join('\n');

  const out = extractOutlineFromText('sample.js', src);
  assert.equal(out.totalLines, 14);
  const alpha = out.symbols.find((s) => s.name === 'alpha');
  const runner = out.symbols.find((s) => s.name === 'Runner');
  const run = out.symbols.find((s) => s.name === 'run');
  assert.deepEqual([alpha.startLine, alpha.endLine], [3, 8]);
  assert.deepEqual([runner.startLine, runner.endLine], [10, 14]);
  assert.deepEqual([run.startLine, run.endLine], [11, 13]);
});

test('extractOutlineFromText extracts Python and Markdown sections accurately', () => {
  const py = [
    'class Store:',
    '    def get(self, k):',
    '        return k',
    '',
    'def standalone():',
    '    return 42',
  ].join('\n');

  const pyOut = extractOutlineFromText('store.py', py);
  assert.equal(pyOut.symbols[0].name, 'Store');
  assert.deepEqual([pyOut.symbols[0].startLine, pyOut.symbols[0].endLine], [1, 3]);
  assert.equal(pyOut.symbols[2].name, 'standalone');
  assert.deepEqual([pyOut.symbols[2].startLine, pyOut.symbols[2].endLine], [5, 6]);

  const md = [
    '# Title',
    'intro',
    '## Part A',
    'body a',
    '## Part B',
    'body b',
  ].join('\n');
  const mdOut = extractOutlineFromText('doc.md', md);
  assert.deepEqual([mdOut.symbols[1].startLine, mdOut.symbols[1].endLine], [3, 4]);
  assert.deepEqual([mdOut.symbols[2].startLine, mdOut.symbols[2].endLine], [5, 6]);
});

test('readSlice extracts named symbol and bounded ranges inside temp workspace', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'define-sym-'));
  try {
    const file = path.join(tmp, 'src', 'math.js');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      [
        'export function add(a, b) {',
        '  return a + b;',
        '}',
        '',
        'export function mul(a, b) {',
        '  return a * b;',
        '}',
      ].join('\n'),
      'utf8'
    );

    const bySymbol = readSlice('src/math.js', { root: tmp, symbol: 'mul' });
    assert.equal(bySymbol.startLine, 5);
    assert.equal(bySymbol.endLine, 7);
    assert.match(bySymbol.formatted, /L5: export function mul/);
    assert.doesNotMatch(bySymbol.formatted, /function add/);

    const outline = getOutline('src/math.js', { root: tmp });
    assert.match(outline.formatted, /L1-3 \[fn\] add\(a, b\)/);

    const map = buildRepoMap({ root: tmp });
    assert.match(map, /src\/: math\.js\[add:1, mul:5\]/);

    const hits = searchCode('return a \\* b', { root: tmp });
    assert.match(hits, /src\/math\.js/);
    assert.match(hits, /L6: return a \* b;/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('isLockOrMinified identifies lockfiles and bundles', () => {
  assert.equal(isLockOrMinified('package-lock.json'), true);
  assert.equal(isLockOrMinified('web/dist/app.min.js'), true);
  assert.equal(isLockOrMinified('src/index.ts'), false);
});

test('syncRepoMap persists .define/map.md and .define/map.json and incrementally updates', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'define-repomap-'));
  try {
    fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({ name: 'demo', main: 'src/index.js', scripts: { test: 'node --test' } }));
    fs.mkdirSync(path.join(tmp, 'src'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'src', 'index.js'), 'export function boot() { return 1; }\n');

    const first = syncRepoMap(tmp);
    assert.equal(first.stats.added, 2);
    assert.equal(fs.existsSync(first.paths.mdPath), true);
    assert.equal(fs.existsSync(first.paths.jsonPath), true);
    assert.match(first.markdown, /# Repo Map: demo/);
    assert.match(first.markdown, /boot:1/);

    // Second run with no changes reuses cache cleanly
    const second = syncRepoMap(tmp);
    assert.equal(second.dirty, false);
    assert.equal(second.stats.cached, 2);

    // Modifying one file incrementally updates only that file
    fs.writeFileSync(path.join(tmp, 'src', 'index.js'), 'export function boot() { return 1; }\nexport function extra() { return 2; }\n');
    const third = syncRepoMap(tmp);
    assert.equal(third.dirty, true);
    assert.equal(third.stats.updated, 1);
    assert.equal(third.stats.cached, 1);
    assert.match(getPersistentMap(tmp), /extra:2/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('polyglot AST backends and cross-language dependency graph work across Go, Python, Rust, JS', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'define-poly-'));
  try {
    fs.writeFileSync(path.join(tmp, 'go.mod'), 'module example.com/app\n\ngo 1.21\n');
    fs.mkdirSync(path.join(tmp, 'internal', 'store'), { recursive: true });
    fs.mkdirSync(path.join(tmp, 'cmd'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'internal', 'store', 'db.go'), 'package store\n\ntype DB struct{}\n\nfunc (d *DB) Ping() bool { return true }\n');
    fs.writeFileSync(path.join(tmp, 'cmd', 'main.go'), 'package main\n\nimport "example.com/app/internal/store"\n\nfunc main() { _ = (&store.DB{}).Ping() }\n');

    fs.mkdirSync(path.join(tmp, 'py'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'py', 'svc.py'), '@staticmethod\ndef check(val):\n    return val\n');
    fs.writeFileSync(path.join(tmp, 'py', 'test_svc.py'), 'from py.svc import check\nassert check(1) == 1\n');

    fs.mkdirSync(path.join(tmp, 'src'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'src', 'util.rs'), 'pub fn norm() {}\n');
    fs.writeFileSync(path.join(tmp, 'src', 'lib.rs'), 'mod util;\npub fn boot() {}\n');

    const pyOutline = getOutline('py/svc.py', { root: tmp });
    assert.equal(pyOutline.symbols[0].name, 'check');
    assert.equal(pyOutline.symbols[0].startLine, 1);

    const goOutline = getOutline('internal/store/db.go', { root: tmp });
    assert.ok(goOutline.symbols.some((s) => s.name === 'Ping'));

    const res = syncRepoMap(tmp);
    assert.equal(res.data.files['internal/store/db.go'].importedBy, 1);
    assert.equal(res.data.files['py/svc.py'].importedBy, 1);
    assert.equal(res.data.files['py/svc.py'].testFile, 'py/test_svc.py');
    assert.equal(res.data.files['src/util.rs'].importedBy, 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('detectIgnoreGaps and applyIgnoreFixes protect heavy directories from context scans', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'define-ign-'));
  try {
    fs.mkdirSync(path.join(tmp, 'dist'), { recursive: true });
    fs.mkdirSync(path.join(tmp, 'node_modules'), { recursive: true });
    fs.writeFileSync(path.join(tmp, '.gitignore'), 'node_modules/\n');

    const gaps = detectIgnoreGaps(tmp);
    assert.deepEqual(gaps, ['dist/']);

    const fixed = applyIgnoreFixes(tmp);
    assert.deepEqual(fixed.added, ['dist/']);
    assert.equal(detectIgnoreGaps(tmp).length, 0);
    assert.match(fs.readFileSync(path.join(tmp, '.antigravityignore'), 'utf8'), /dist\//);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
