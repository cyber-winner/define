#!/usr/bin/env node
'use strict';

const { spawnSync } = require('child_process');
const { condenseOutput } = require('../lib/condense');

const argv = process.argv.slice(2);
const dashIdx = argv.indexOf('--');
const cmdArgs = dashIdx >= 0 ? argv.slice(dashIdx + 1) : argv;

if (cmdArgs.length === 0) {
  process.stderr.write('Usage: define-condense [--] <command...>\n');
  process.exit(2);
}

const command = cmdArgs.length === 1 ? cmdArgs[0] : cmdArgs.join(' ');
const isWin = process.platform === 'win32';
const res = spawnSync(isWin ? 'cmd.exe' : 'sh', isWin ? ['/d', '/s', '/c', command] : ['-c', command], {
  encoding: 'utf8',
  maxBuffer: 8 * 1024 * 1024,
});

const raw = `${res.stdout || ''}${res.stderr || ''}`;
const exitCode = res.status ?? (res.error ? 1 : 0);
const out = condenseOutput(raw, { command, exitCode });
process.stdout.write(out.text + '\n');
process.exit(exitCode);
