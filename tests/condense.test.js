'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { condenseOutput } = require('../lib/condense');

test('condenseOutput collapses passing test chatter and strips ANSI', () => {
  const raw = [
    '\x1b[32mPASS\x1b[0m tests/a.test.js',
    '\x1b[32mPASS\x1b[0m tests/b.test.js',
    '\x1b[32mPASS\x1b[0m tests/c.test.js',
    '✔ test one',
    '✔ test two',
    'Tests: 5 passed, 5 total',
  ].join('\n');

  const out = condenseOutput(raw, { command: 'npm test', exitCode: 0 });
  assert.equal(out.mode, 'test');
  assert.match(out.text, /PASS \(5 passing lines collapsed\)/);
  assert.match(out.text, /Tests: 5 passed, 5 total/);
  assert.doesNotMatch(out.text, /\x1b\[/);
});

test('condenseOutput preserves failure traces while stripping passing lines', () => {
  const raw = [
    'PASS tests/ok1.test.js',
    'PASS tests/ok2.test.js',
    'FAIL tests/broken.test.js',
    'AssertionError: expected 2 to equal 3',
    '    at Object.<anonymous> (tests/broken.test.js:12:5)',
    'Tests: 1 failed, 2 passed, 3 total',
  ].join('\n');

  const out = condenseOutput(raw, { command: 'vitest run', exitCode: 1 });
  assert.match(out.text, /\[2 passing lines omitted\]/);
  assert.match(out.text, /FAIL tests\/broken\.test\.js/);
  assert.match(out.text, /AssertionError: expected 2 to equal 3/);
  assert.match(out.text, /exit=1/);
});

test('condenseOutput skips lockfile hunks in git diff', () => {
  const raw = [
    'diff --git a/package-lock.json b/package-lock.json',
    'index 111..222 100644',
    '+ "huge": "noise"',
    'diff --git a/src/app.js b/src/app.js',
    'index 333..444 100644',
    '@@ -1 +1 @@',
    '-const a = 1;',
    '+const a = 2;',
  ].join('\n');

  const out = condenseOutput(raw, { command: 'git diff', exitCode: 0 });
  assert.equal(out.mode, 'diff');
  assert.match(out.text, /package-lock\.json \[generated\/lockfile hunk omitted\]/);
  assert.doesNotMatch(out.text, /"huge": "noise"/);
  assert.match(out.text, /\+const a = 2;/);
});

test('condenseOutput preserves CRLF lines while resolving spinner \\r overwrites', () => {
  const raw = 'spinner\rfirst_line\r\nsecond_line\r\n';
  const out = condenseOutput(raw, { command: 'echo ok', exitCode: 0 });
  assert.match(out.text, /first_line/);
  assert.match(out.text, /second_line/);
  assert.doesNotMatch(out.text, /spinner/);
});
