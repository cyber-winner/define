#!/usr/bin/env node
'use strict';

// Packages a clean zero-warning Antigravity plugin directory/zip containing only
// Antigravity-native plugin files (plugin.json, hooks.json, mcp_config.json, rules/, skills/, lib/, mcp/, hooks/, scripts/, native/, bin/, assets/).

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const outZip = path.resolve(process.argv[2] || path.join(ROOT, 'dist', 'define-antigravity.zip'));

const INCLUDE = [
  'plugin.json',
  'hooks.json',
  'mcp_config.json',
  'package.json',
  'LICENSE',
  'README.md',
  'assets',
  'rules',
  'skills',
  'hooks',
  'lib',
  'mcp',
  'scripts',
  'native',
  'bin',
];

const EXCLUDE_FILES = new Set(['claude-codex-hooks.json', 'copilot-hooks.json', 'gemini-hooks.json']);

function copyFiltered(src, dest) {
  const st = fs.statSync(src);
  if (st.isDirectory()) {
    const base = path.basename(src);
    if (base === 'target' || base === '__pycache__' || base === 'native' && path.basename(path.dirname(src)) === 'bin') {
      return;
    }
    fs.mkdirSync(dest, { recursive: true });
    for (const ent of fs.readdirSync(src)) {
      copyFiltered(path.join(src, ent), path.join(dest, ent));
    }
    return;
  }
  if (EXCLUDE_FILES.has(path.basename(src))) return;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'define-agy-pkg-'));
try {
  const pkgRoot = path.join(stage, 'define');
  fs.mkdirSync(pkgRoot, { recursive: true });
  for (const item of INCLUDE) {
    const src = path.join(ROOT, item);
    if (fs.existsSync(src)) copyFiltered(src, path.join(pkgRoot, item));
  }
  fs.mkdirSync(path.dirname(outZip), { recursive: true });
  if (fs.existsSync(outZip)) fs.unlinkSync(outZip);
  execFileSync('zip', ['-rq', outZip, '.'], { cwd: pkgRoot });
  process.stdout.write(`Packaged ${outZip}\n`);
} finally {
  fs.rmSync(stage, { recursive: true, force: true });
}
