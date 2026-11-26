#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'bin', 'native');
const EXT = process.platform === 'win32' ? '.exe' : '';
const strict = process.argv.includes('--strict');

fs.mkdirSync(OUT_DIR, { recursive: true });

function hasCmd(cmd, args = ['--version']) {
  const res = spawnSync(cmd, args, { stdio: 'ignore' });
  return res.status === 0;
}

const results = [];

// 1. Build Rust define-fast
if (hasCmd('cargo')) {
  const rustDir = path.join(ROOT, 'native', 'define-fast');
  const res = spawnSync('cargo', ['build', '--release'], { cwd: rustDir, encoding: 'utf8' });
  const built = path.join(rustDir, 'target', 'release', `define-fast${EXT}`);
  const dest = path.join(OUT_DIR, `define-fast${EXT}`);
  if (res.status === 0 && fs.existsSync(built)) {
    fs.copyFileSync(built, dest);
    if (process.platform !== 'win32') fs.chmodSync(dest, 0o755);
    results.push(`rust: built ${path.relative(ROOT, dest)}`);
  } else {
    results.push(`rust: failed (${(res.stderr || '').trim().slice(0, 160)})`);
    if (strict) process.exit(1);
  }
} else if (hasCmd('rustc')) {
  const src = path.join(ROOT, 'native', 'define-fast', 'src', 'main.rs');
  const dest = path.join(OUT_DIR, `define-fast${EXT}`);
  const res = spawnSync('rustc', ['-O', src, '-o', dest], { encoding: 'utf8' });
  if (res.status === 0 && fs.existsSync(dest)) {
    if (process.platform !== 'win32') fs.chmodSync(dest, 0o755);
    results.push(`rust(rustc): built ${path.relative(ROOT, dest)}`);
  } else if (strict) {
    process.exit(1);
  }
} else {
  results.push('rust: skipped (cargo/rustc not found; Node fallback active)');
}

// 2. Build Go define-go
if (hasCmd('go', ['version'])) {
  const goDir = path.join(ROOT, 'native', 'define-go');
  const dest = path.join(OUT_DIR, `define-go${EXT}`);
  const res = spawnSync('go', ['build', '-o', dest, '.'], { cwd: goDir, encoding: 'utf8' });
  if (res.status === 0 && fs.existsSync(dest)) {
    if (process.platform !== 'win32') fs.chmodSync(dest, 0o755);
    results.push(`go: built ${path.relative(ROOT, dest)}`);
  } else {
    results.push(`go: failed (${(res.stderr || '').trim().slice(0, 160)})`);
    if (strict) process.exit(1);
  }
} else {
  results.push('go: skipped (go not found; regex fallback active)');
}

process.stdout.write(results.join('\n') + '\n');
