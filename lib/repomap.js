#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const {
  buildRepoMap,
  extractOutlineFromText,
  isLockOrMinified,
  listProjectFiles,
} = require('./symbols');

const MAP_DIR = '.define';
const MAP_JSON = 'map.json';
const MAP_MD = 'map.md';

const SKIP_MAP_DIR_RE = /(^|\/)(\.define|node_modules|\.git|dist|build|out|vendor|venv|\.venv|__pycache__|coverage|\.next|\.nuxt|\.svelte-kit|target|tmp|\.cache|\.turbo)(\/|$)/;
const SKIP_MAP_FILE_RE = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|uv\.lock|poetry\.lock|[^/]*\.(min\.js|min\.css|bundle\.js|map))$/i;
const SRC_FILE_RE = /\.(js|jsx|mjs|cjs|ts|tsx|mts|cts|py|go|rs|java|kt|kts|cs|php|rb|swift|c|h|cc|cpp|hpp|md|json|yaml|yml|toml|sh|bash|zsh)$/i;
const PRIORITY_DIR_RE = /(^|\/)(src|lib|core|app|api|routes?|services?|controllers?|models?|utils?|helpers?|hooks?|mcp|components?|cmd|pkg|internal)(\/|$)/i;

function getMapPaths(root = process.cwd()) {
  const absRoot = path.resolve(root);
  const dir = path.join(absRoot, MAP_DIR);
  return {
    root: absRoot,
    dir,
    jsonPath: path.join(dir, MAP_JSON),
    mdPath: path.join(dir, MAP_MD),
  };
}

function readJsonSafe(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
}

function getGitHead(root) {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 1500,
    }).trim();
  } catch {
    return '';
  }
}

function detectProjectMeta(root, files) {
  const name = path.basename(root);
  const stack = new Set();
  const entryPoints = [];
  const scripts = {};

  const pkgPath = path.join(root, 'package.json');
  const pkg = readJsonSafe(pkgPath);
  if (pkg) {
    stack.add('node');
    if (pkg.main) entryPoints.push(String(pkg.main));
    if (typeof pkg.bin === 'string') entryPoints.push(pkg.bin);
    else if (pkg.bin && typeof pkg.bin === 'object') entryPoints.push(...Object.values(pkg.bin).map(String));
    if (pkg.scripts && typeof pkg.scripts === 'object') {
      for (const [k, v] of Object.entries(pkg.scripts).slice(0, 8)) {
        scripts[k] = String(v).slice(0, 80);
      }
    }
  }

  if (files.some((f) => f === 'pyproject.toml' || f === 'requirements.txt' || f.endsWith('.py'))) stack.add('python');
  if (files.some((f) => f === 'go.mod' || f.endsWith('.go'))) stack.add('go');
  if (files.some((f) => f === 'Cargo.toml' || f.endsWith('.rs'))) stack.add('rust');
  if (files.some((f) => f.endsWith('.ts') || f.endsWith('.tsx'))) stack.add('typescript');

  for (const f of files) {
    if (/(^|\/)(index|main|app|server|cli)\.(js|ts|py|go|rs)$/i.test(f) && !entryPoints.includes(f)) {
      entryPoints.push(f);
    }
  }

  return {
    name: (pkg && pkg.name) || name,
    stack: [...stack],
    entryPoints: [...new Set(entryPoints)].slice(0, 8),
    scripts,
  };
}

function formatMarkdownMap(data) {
  const fileEntries = Object.entries(data.files || {});
  const totalSymbols = fileEntries.reduce((acc, [, info]) => acc + (info.symbols ? info.symbols.length : 0), 0);

  const lines = [
    `# Repo Map: ${data.project.name}`,
    `Generated: ${data.generatedAt}${data.gitHead ? ` (git ${data.gitHead})` : ''} | Files: ${fileEntries.length} | Symbols: ${totalSymbols}`,
  ];
  if (data.project.stack.length) lines.push(`Stack: ${data.project.stack.join(', ')}`);
  if (data.project.entryPoints.length) lines.push(`Entry: ${data.project.entryPoints.join(', ')}`);
  const scriptKeys = Object.keys(data.project.scripts || {});
  if (scriptKeys.length) {
    lines.push(`Scripts: ${scriptKeys.map((k) => `${k}=\`${data.project.scripts[k]}\``).join(' | ')}`);
  }

  const dirs = new Map();
  for (const [rel, info] of fileEntries.sort((a, b) => a[0].localeCompare(b[0]))) {
    const dir = (path.dirname(rel) === '.' ? '.' : path.dirname(rel)).replace(/\\/g, '/');
    const arr = dirs.get(dir) || [];
    arr.push({ file: path.basename(rel), ...info });
    dirs.set(dir, arr);
  }

  lines.push('', '## Structure');
  for (const [dir, items] of dirs) {
    lines.push(`### ${dir}/ (${items.length})`);
    for (const item of items) {
      const syms = (item.symbols || [])
        .slice(0, 12)
        .map((s) => `${s.name}:${s.line}`)
        .join(', ');
      const extra = item.symbols && item.symbols.length > 12 ? `, +${item.symbols.length - 12}` : '';
      lines.push(`- \`${item.file}\` (${item.lines}L)${syms ? `: ${syms}${extra}` : ''}`);
    }
  }
  return lines.join('\n') + '\n';
}

function syncRepoMap(root = process.cwd(), opts = {}) {
  const paths = getMapPaths(root);
  const existing = opts.force ? null : readJsonSafe(paths.jsonPath);
  const prevFiles = (existing && existing.files && typeof existing.files === 'object') ? existing.files : {};

  const candidates = listProjectFiles(paths.root)
    .map((f) => f.replace(/\\/g, '/'))
    .filter((f) => SRC_FILE_RE.test(f) && !SKIP_MAP_DIR_RE.test(f) && !SKIP_MAP_FILE_RE.test(f) && !isLockOrMinified(f));

  const nextFiles = {};
  let added = 0;
  let updated = 0;
  let cached = 0;
  let totalSymbols = 0;

  for (const rel of candidates) {
    const full = path.join(paths.root, rel);
    let stat;
    try {
      stat = fs.lstatSync(full);
      if (!stat.isFile() || stat.size > 512 * 1024) continue;
    } catch {
      continue;
    }

    const prev = prevFiles[rel];
    if (prev && prev.mtimeMs === stat.mtimeMs && prev.size === stat.size && Array.isArray(prev.symbols)) {
      nextFiles[rel] = prev;
      cached++;
      totalSymbols += prev.symbols.length;
      continue;
    }

    let text;
    try {
      text = fs.readFileSync(full, 'utf8');
    } catch {
      continue;
    }

    const outline = extractOutlineFromText(full, text, 60);
    const symbols = outline.symbols
      .filter((s) => !s.name.startsWith('_'))
      .map((s) => ({ name: s.name, kind: s.kind, line: s.startLine }));

    nextFiles[rel] = {
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      lines: outline.totalLines,
      symbols,
    };
    totalSymbols += symbols.length;
    if (prev) updated++;
    else added++;
  }

  const prevKeys = Object.keys(prevFiles);
  const removed = prevKeys.filter((k) => !Object.prototype.hasOwnProperty.call(nextFiles, k)).length;
  const dirty = !existing || Boolean(opts.force) || added > 0 || updated > 0 || removed > 0 || !fs.existsSync(paths.mdPath);

  const mapData = dirty
    ? {
        version: 1,
        root: '.',
        generatedAt: new Date().toISOString(),
        gitHead: getGitHead(paths.root),
        project: detectProjectMeta(paths.root, candidates),
        files: nextFiles,
      }
    : existing;

  const markdown = dirty ? formatMarkdownMap(mapData) : fs.readFileSync(paths.mdPath, 'utf8');

  if (dirty && opts.write !== false) {
    fs.mkdirSync(paths.dir, { recursive: true });
    fs.writeFileSync(paths.jsonPath, JSON.stringify(mapData, null, 2) + '\n', 'utf8');
    fs.writeFileSync(paths.mdPath, markdown, 'utf8');
  }

  return {
    data: mapData,
    markdown,
    paths,
    dirty,
    stats: {
      totalFiles: Object.keys(nextFiles).length,
      totalSymbols,
      added,
      updated,
      removed,
      cached,
    },
  };
}

function formatCompactMap(data, opts = {}) {
  const budget = Math.max(400, Math.min(Number(opts.budget) || 2200, 12000));
  const queryTerms = String(opts.query || '')
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 2);

  const entries = Object.entries(data.files || {});
  const scoreRel = (rel) => {
    let score = PRIORITY_DIR_RE.test(rel) ? 2 : 0;
    const low = rel.toLowerCase();
    for (const q of queryTerms) {
      if (low.includes(q)) score += 10;
    }
    return score;
  };

  entries.sort((a, b) => scoreRel(b[0]) - scoreRel(a[0]) || a[0].localeCompare(b[0]));

  const dirGroups = new Map();
  for (const [rel, info] of entries) {
    const dir = (path.dirname(rel) === '.' ? '.' : path.dirname(rel)).replace(/\\/g, '/');
    const arr = dirGroups.get(dir) || [];
    arr.push({ file: path.basename(rel), symbols: info.symbols || [] });
    dirGroups.set(dir, arr);
  }

  const stackTag = data.project && data.project.stack && data.project.stack.length ? ` [${data.project.stack.join(',')}]` : '';
  const header = `cached map: ${entries.length} files${stackTag} (.define/map.md)`;
  const lines = [header];
  let used = header.length;
  let skippedDirs = 0;

  for (const [dir, items] of dirGroups) {
    const parts = [];
    for (const item of items.slice(0, 8)) {
      const syms = item.symbols
        .slice(0, items.length > 5 ? 3 : 6)
        .map((s) => `${s.name}:${s.line}`)
        .join(', ');
      parts.push(syms ? `${item.file}[${syms}]` : item.file);
    }
    if (items.length > 8) parts.push(`+${items.length - 8}`);
    const line = `${dir}/: ${parts.join(' | ')}`;
    if (used + line.length + 1 > budget) {
      skippedDirs++;
      continue;
    }
    lines.push(line);
    used += line.length + 1;
  }

  if (skippedDirs > 0) {
    lines.push(`(${skippedDirs} more dirs; see .define/map.md or pass query=...)`);
  }
  return lines.join('\n');
}

function getPersistentMap(root = process.cwd(), opts = {}) {
  const paths = getMapPaths(root);
  const hasSaved = fs.existsSync(paths.jsonPath);

  if (opts.save || opts.refresh || hasSaved) {
    const res = syncRepoMap(paths.root, { force: Boolean(opts.refresh), write: true });
    const compact = formatCompactMap(res.data, opts);
    if (opts.save || opts.refresh) {
      return `${compact}\n[saved .define/map.md (${res.stats.totalFiles} files, ${res.stats.totalSymbols} symbols; cached=${res.stats.cached}, updated=${res.stats.added + res.stats.updated}, removed=${res.stats.removed})]`;
    }
    return compact;
  }

  return buildRepoMap({ root: paths.root, query: opts.query, budget: opts.budget });
}

module.exports = {
  formatCompactMap,
  formatMarkdownMap,
  getMapPaths,
  getPersistentMap,
  syncRepoMap,
};
