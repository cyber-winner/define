#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const GITHUB_SLUG = 'cyber-winner/define';
const GITHUB_URL = `https://github.com/${GITHUB_SLUG}`;

function hasBin(name) {
  const probe = process.platform === 'win32' ? 'where' : 'which';
  return spawnSync(probe, [name], { stdio: 'ignore' }).status === 0;
}

function run(cmd, args, opts = {}) {
  return spawnSync(cmd, args, { encoding: 'utf8', stdio: 'pipe', ...opts });
}

function installDetected(useLocal) {
  const src = useLocal ? ROOT : GITHUB_URL;
  const slugOrPath = useLocal ? ROOT : GITHUB_SLUG;

  process.stdout.write('Building optional native helpers (Rust/Go)...\n');
  spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'build-native.js')], { stdio: 'inherit' });

  const installed = [];

  if (hasBin('agy')) {
    const r = run('agy', ['plugin', 'install', src]);
    installed.push(`antigravity: ${r.status === 0 ? 'installed' : (r.stderr || r.stdout).trim()}`);
  }

  if (hasBin('claude')) {
    run('claude', ['plugin', 'marketplace', 'add', slugOrPath]);
    run('claude', ['plugin', 'marketplace', 'update', 'define']);
    const r = run('claude', ['plugin', 'install', 'define@define']);
    const u = run('claude', ['plugin', 'update', 'define@define']);
    const ok = r.status === 0 || u.status === 0;
    installed.push(`claude: ${ok ? 'installed/updated' : (r.stderr || r.stdout).trim()}`);
  }

  if (hasBin('codex')) {
    run('codex', ['plugin', 'marketplace', 'add', slugOrPath]);
    const r = run('codex', ['plugin', 'add', 'define@define']);
    installed.push(`codex: ${r.status === 0 ? 'installed' : (r.stderr || r.stdout).trim()}`);
  }

  if (hasBin('gemini')) {
    const r = run('gemini', ['extensions', 'install', src]);
    if (r.status === 0) {
      run(process.execPath, [path.join(ROOT, 'scripts', 'install-gemini-hooks.js')]);
      installed.push('gemini-cli: installed (+ hooks)');
    } else {
      installed.push(`gemini-cli: ${(r.stderr || r.stdout).trim()}`);
    }
  }

  if (hasBin('copilot')) {
    run('copilot', ['plugin', 'marketplace', 'add', slugOrPath]);
    const r = run('copilot', ['plugin', 'install', 'define@define']);
    installed.push(`copilot-cli: ${r.status === 0 ? 'installed' : (r.stderr || r.stdout).trim()}`);
  }

  if (installed.length === 0) {
    process.stdout.write('No supported agent CLIs detected on PATH.\n');
    return;
  }
  process.stdout.write(installed.join('\n') + '\n');
}

function showStatus() {
  const ext = process.platform === 'win32' ? '.exe' : '';
  const rustBin = fs.existsSync(path.join(ROOT, 'bin', 'native', `define-fast${ext}`));
  const goBin = fs.existsSync(path.join(ROOT, 'bin', 'native', `define-go${ext}`));
  const pyOk = hasBin('python3') || hasBin('python');

  process.stdout.write(
    [
      `DEFINE v1.2.0 (${ROOT})`,
      `Backends: node=yes, python-ast=${pyOk ? 'yes' : 'no'}, rust-fast=${rustBin ? 'built' : 'fallback'}, go-ast=${goBin ? 'built' : 'fallback'}`,
      `CLIs on PATH: ${['claude', 'codex', 'agy', 'gemini', 'copilot'].filter(hasBin).join(', ') || 'none'}`,
    ].join('\n') + '\n'
  );
}

const [, , cmd, ...rest] = process.argv;

if (!cmd || cmd === '--help' || cmd === '-h' || cmd === 'help') {
  process.stdout.write(
    [
      'Usage: define <command>',
      '  install [--local]  Build native Rust/Go helpers and install plugin across detected CLIs',
      '  build              Compile optional Rust (define-fast) and Go (define-go) binaries',
      '  status             Show active native backends and detected agent CLIs',
      '  map [dir]          Build/refresh persistent .define/map.md & .define/map.json',
      '  condense -- <cmd>  Run and condense command output',
      '  bench              Run local byte/token savings benchmark',
      '  eval               Run offline/live A/B agentic benchmark suite',
    ].join('\n') + '\n'
  );
  process.exit(0);
}

const scriptMap = {
  build: ['scripts', 'build-native.js'],
  map: ['scripts', 'map.js'],
  condense: ['scripts', 'condense.js'],
  bench: ['scripts', 'bench.js'],
  eval: ['scripts', 'eval.js'],
};

if (cmd === 'install') {
  installDetected(rest.includes('--local'));
} else if (cmd === 'status') {
  showStatus();
} else if (scriptMap[cmd]) {
  const res = spawnSync(process.execPath, [path.join(ROOT, ...scriptMap[cmd]), ...rest], { stdio: 'inherit' });
  process.exit(res.status ?? 0);
} else {
  process.stderr.write(`Unknown command: ${cmd}\n`);
  process.exit(2);
}
