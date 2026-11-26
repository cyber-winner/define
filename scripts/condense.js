#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { condenseOutput } = require('../lib/condense');

const EXT = process.platform === 'win32' ? '.exe' : '';
const NATIVE_FAST = path.resolve(__dirname, '..', 'bin', 'native', `define-fast${EXT}`);

const argv = process.argv.slice(2);
const dashIdx = argv.indexOf('--');
const cmdArgs = dashIdx >= 0 ? argv.slice(dashIdx + 1) : argv;

if (cmdArgs.length === 0) {
  process.stderr.write('Usage: define-condense [--] <command...>\n');
  process.exit(2);
}

const command = cmdArgs.length === 1 ? cmdArgs[0] : cmdArgs.join(' ');

if (process.env.DEFINE_NATIVE !== '0' && fs.existsSync(NATIVE_FAST)) {
  const fast = spawnSync(NATIVE_FAST, ['run', '--', command], {
    stdio: 'inherit',
  });
  process.exit(fast.status ?? 1);
}

const res = spawnSync(command, [], {
  shell: true,
  encoding: 'utf8',
  maxBuffer: 8 * 1024 * 1024,
});

const raw = `${res.stdout || ''}${res.stderr || ''}`;
const exitCode = res.status ?? (res.error ? 1 : 0);
const out = condenseOutput(raw, { command, exitCode });
process.stdout.write(out.text + '\n');
process.exit(exitCode);
