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
const { getPersistentMap, syncRepoMap } = require('../lib/repomap');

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
