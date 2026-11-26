#!/usr/bin/env node
'use strict';

// Measures real byte / estimated-token reduction on this repository across:
// 1. Full file read vs define_outline + define_slice
// 2. Raw test output vs condenseOutput

const fs = require('fs');
const path = require('path');
const { getOutline, readSlice, buildRepoMap } = require('../lib/symbols');
const { condenseOutput } = require('../lib/condense');

const ROOT = path.resolve(__dirname, '..');
const target = path.join(ROOT, 'lib', 'symbols.js');
const rawBytes = fs.statSync(target).size;

const outline = getOutline('lib/symbols.js', { root: ROOT });
const slice = readSlice('lib/symbols.js', { root: ROOT, symbol: 'buildRepoMap' });
const surgicalBytes = Buffer.byteLength(outline.formatted, 'utf8') + Buffer.byteLength(slice.formatted, 'utf8');
const pctReadSaved = Math.round(((rawBytes - surgicalBytes) / rawBytes) * 100);

const simulatedTestLines = [];
for (let i = 1; i <= 180; i++) simulatedTestLines.push(`PASS tests/unit_${i}.test.js (${i}ms)`);
simulatedTestLines.push('FAIL tests/auth.test.js');
simulatedTestLines.push('AssertionError: expected 401 to equal 200');
simulatedTestLines.push('    at Object.<anonymous> (tests/auth.test.js:42:9)');
simulatedTestLines.push('Tests: 1 failed, 180 passed, 181 total');
const rawLog = simulatedTestLines.join('\n');
const condensed = condenseOutput(rawLog, { command: 'vitest run', exitCode: 1 });
const pctLogSaved = Math.round(((rawLog.length - condensed.text.length) / rawLog.length) * 100);

const map = buildRepoMap({ root: ROOT, budget: 2200 });

process.stdout.write(
  [
    'DEFINE Local Benchmark',
    `1. File inspection (lib/symbols.js): raw ${rawBytes} B (~${Math.ceil(rawBytes / 4)} tok) -> outline+slice ${surgicalBytes} B (~${Math.ceil(surgicalBytes / 4)} tok) [-${pctReadSaved}%]`,
    `2. Failure test log (181 suites):    raw ${rawLog.length} B (~${Math.ceil(rawLog.length / 4)} tok) -> condensed ${condensed.text.length} B (~${Math.ceil(condensed.text.length / 4)} tok) [-${pctLogSaved}%]`,
    `3. Repo symbol map size:             ${Buffer.byteLength(map, 'utf8')} B (~${Math.ceil(map.length / 4)} tok)`,
  ].join('\n') + '\n'
);
