#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const {
  batchParseGoAst,
  batchParseNativeAst,
  batchParsePythonAst,
  buildRepoMap,
  extractImports,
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
const TEST_FILE_RE = /(^|\/)(tests?|__tests__|spec)(\/|$)|(_test|\.test|\.spec)\.[a-z0-9]+$|(^|\/)test_[^/]+\.py$/i;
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

function readGoModuleName(root) {
  try {
    const content = fs.readFileSync(path.join(root, 'go.mod'), 'utf8');
    const m = content.match(/^\s*module\s+([^\s]+)/m);
    return m ? m[1] : '';
  } catch {
    return '';
  }
}

function resolveImportSpec(fromRel, spec, fileSet, goModule = '') {
  if (!spec) return null;
  const fromDir = path.dirname(fromRel);
  const tryMatch = (base) => {
    const norm = base.replace(/\\/g, '/').replace(/^\.\//, '');
    if (fileSet.has(norm)) return norm;
    for (const ext of ['.js', '.ts', '.tsx', '.jsx', '.mjs', '.cjs', '.py', '.go', '.rs', '.h', '.hpp']) {
      if (fileSet.has(norm + ext)) return norm + ext;
    }
    for (const idx of ['/index.js', '/index.ts', '/index.tsx', '/__init__.py', '/mod.rs']) {
      if (fileSet.has(norm + idx)) return norm + idx;
    }
    // Go package directory import -> link first .go file in that package dir
    const prefix = norm ? `${norm}/` : '';
    if (prefix) {
      for (const f of fileSet) {
        if (f.startsWith(prefix) && f.endsWith('.go') && !f.slice(prefix.length).includes('/')) {
          return f;
        }
      }
    }
    return null;
  };

  if (spec.startsWith('mod:')) {
    const modName = spec.slice(4);
    const dir = fromDir === '.' ? '' : fromDir.replace(/\\/g, '/');
    return tryMatch(path.posix.join(dir, modName));
  }

  if (spec.startsWith('crate::')) {
    const parts = spec.slice(7).split('::');
    return tryMatch(path.posix.join('src', parts[0])) || tryMatch(parts[0]);
  }

  if (fromRel.endsWith('.go') && goModule && spec.startsWith(goModule + '/')) {
    return tryMatch(spec.slice(goModule.length + 1));
  }

  if (spec.startsWith('.')) {
    if (fromRel.endsWith('.py') && !spec.includes('/')) {
      const dots = spec.match(/^\.+/)[0].length;
      const mod = spec.slice(dots).replace(/\./g, '/');
      let dir = fromDir;
      for (let i = 1; i < dots; i++) dir = path.dirname(dir);
      return tryMatch(path.posix.join(dir === '.' ? '' : dir.replace(/\\/g, '/'), mod));
    }
    const joined = path.posix.normalize(path.posix.join(fromDir === '.' ? '' : fromDir.replace(/\\/g, '/'), spec));
    return tryMatch(joined);
  }

  // Python module import from repo root (e.g. from pkg.sub import x)
  if (fromRel.endsWith('.py') && /^[A-Za-z_][\w.]*$/.test(spec)) {
    return tryMatch(spec.replace(/\./g, '/'));
  }
  return null;
}

function linkTestFiles(filesMap) {
  const keys = Object.keys(filesMap);
  const testFiles = keys.filter((k) => TEST_FILE_RE.test(k));
  for (const rel of keys) {
    if (TEST_FILE_RE.test(rel)) continue;
    const base = path.basename(rel, path.extname(rel)).toLowerCase();
    const match = testFiles.find((t) => {
      const tBase = path.basename(t).toLowerCase();
      return (
        tBase.startsWith(`${base}.`) ||
        tBase.startsWith(`${base}_test.`) ||
        tBase === `test_${base}.py` ||
        (filesMap[t] && (filesMap[t].resolvedImports || []).includes(rel))
      );
    });
    if (match) filesMap[rel].testFile = match;
  }
}

function computeDependencyGraph(filesMap, root = process.cwd()) {
  const fileSet = new Set(Object.keys(filesMap));
  const usedByMap = new Map();
  const goModule = readGoModuleName(root);

  for (const [rel, info] of Object.entries(filesMap)) {
    const resolved = [];
    for (const spec of info.rawImports || []) {
      const target = resolveImportSpec(rel, spec, fileSet, goModule);
      if (target && target !== rel && !resolved.includes(target)) {
        resolved.push(target);
        const callers = usedByMap.get(target) || [];
        callers.push(rel);
        usedByMap.set(target, callers);
      }
    }
    info.resolvedImports = resolved;
  }

  for (const [rel, info] of Object.entries(filesMap)) {
    const callers = usedByMap.get(rel) || [];
    info.importedBy = callers.length;
    info.usedBy = callers.slice(0, 8);
  }
  linkTestFiles(filesMap);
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

const HEAVY_DIRS = ['node_modules', 'dist', 'build', 'target', '.next', '.nuxt', '__pycache__', 'coverage', '.venv', 'venv'];

function detectIgnoreGaps(root) {
  const ignoreFiles = ['.gitignore', '.antigravityignore', '.claudeignore', '.geminiignore'];
  const existingLines = new Set();
  for (const name of ignoreFiles) {
    try {
      const content = fs.readFileSync(path.join(root, name), 'utf8');
      for (const l of content.split(/\r?\n/)) {
        const clean = l.trim().replace(/^\//, '').replace(/\/$/, '');
        if (clean && !clean.startsWith('#')) existingLines.add(clean);
      }
    } catch {
      // Missing ignore file
    }
  }

  const missing = [];
  for (const dir of HEAVY_DIRS) {
    if (fs.existsSync(path.join(root, dir)) && !existingLines.has(dir)) {
      missing.push(`${dir}/`);
    }
  }
  return missing;
}

function applyIgnoreFixes(root, targets = ['.antigravityignore', '.claudeignore', '.geminiignore']) {
  const missing = detectIgnoreGaps(root);
  if (missing.length === 0) return { added: [], updatedFiles: [] };
  const updatedFiles = [];
  for (const rel of targets) {
    const full = path.join(root, rel);
    let current = '';
    try {
      current = fs.readFileSync(full, 'utf8');
    } catch {
      current = '';
    }
    const toAppend = missing.filter((p) => !current.includes(p));
    if (toAppend.length === 0) continue;
    const prefix = current && !current.endsWith('\n') ? '\n' : '';
    fs.writeFileSync(full, `${current}${prefix}${toAppend.join('\n')}\n`, 'utf8');
    updatedFiles.push(rel);
  }
  return { added: missing, updatedFiles };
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

  const hubs = fileEntries
    .filter(([, info]) => (info.importedBy || 0) > 0)
    .sort((a, b) => (b[1].importedBy || 0) - (a[1].importedBy || 0) || a[0].localeCompare(b[0]))
    .slice(0, 6);
  if (hubs.length) {
    lines.push(`Hubs: ${hubs.map(([rel, info]) => `\`${rel}\` (usedBy:${info.importedBy})`).join(', ')}`);
  }
  if (data.ignoreGaps && data.ignoreGaps.length) {
    lines.push(`Ignore gaps: ${data.ignoreGaps.join(', ')} (run \`node scripts/map.js --fix-ignore\`)`);
  }

  const dirs = new Map();
  for (const [rel, info] of fileEntries.sort((a, b) => (b[1].importedBy || 0) - (a[1].importedBy || 0) || a[0].localeCompare(b[0]))) {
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
      const meta = [];
      if (item.importedBy > 0) meta.push(`in:${item.importedBy}`);
      if (item.testFile) meta.push(`test:${item.testFile}`);
      const metaStr = meta.length ? ` [${meta.join(' ')}]` : '';
      lines.push(`- \`${item.file}\` (${item.lines}L${metaStr})${syms ? `: ${syms}${extra}` : ''}`);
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
  const uncachedMeta = [];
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
    if (
      prev &&
      prev.mtimeMs === stat.mtimeMs &&
      prev.size === stat.size &&
      Array.isArray(prev.symbols) &&
      Array.isArray(prev.rawImports)
    ) {
      nextFiles[rel] = { ...prev };
      cached++;
      totalSymbols += prev.symbols.length;
      continue;
    }

    uncachedMeta.push({ rel, full, stat, isUpdate: Boolean(prev) });
  }

  // Batch native AST extraction for uncached Python, Go, and Rust/JS/C/Java/etc. files
  const pyPaths = uncachedMeta.filter((m) => m.rel.endsWith('.py')).map((m) => m.full);
  const goPaths = uncachedMeta.filter((m) => m.rel.endsWith('.go')).map((m) => m.full);
  const nativePaths = uncachedMeta
    .filter((m) => /\.(rs|js|jsx|mjs|cjs|ts|tsx|mts|cts|c|h|cc|cpp|hpp|java|kt|kts|cs|php|swift|rb)$/i.test(m.rel))
    .map((m) => m.full);
  const pyAstMap = process.env.DEFINE_AST !== '0' ? batchParsePythonAst(pyPaths) : {};
  const goAstMap = process.env.DEFINE_AST !== '0' ? batchParseGoAst(goPaths) : {};
  const nativeAstMap = process.env.DEFINE_AST !== '0' ? batchParseNativeAst(nativePaths) : {};

  for (const item of uncachedMeta) {
    const astHit = pyAstMap[item.full] || goAstMap[item.full] || nativeAstMap[item.full];
    if (astHit && !astHit.error && Array.isArray(astHit.symbols)) {
      const symbols = astHit.symbols
        .filter((s) => !s.name.startsWith('_'))
        .map((s) => ({ name: s.name, kind: s.kind, line: s.startLine }));
      nextFiles[item.rel] = {
        mtimeMs: item.stat.mtimeMs,
        size: item.stat.size,
        lines: astHit.totalLines,
        symbols,
        rawImports: astHit.imports || [],
      };
      totalSymbols += symbols.length;
      if (item.isUpdate) updated++;
      else added++;
      continue;
    }

    let text;
    try {
      text = fs.readFileSync(item.full, 'utf8');
    } catch {
      continue;
    }

    const outline = extractOutlineFromText(item.full, text, 60, { ast: false, root: paths.root });
    const symbols = outline.symbols
      .filter((s) => !s.name.startsWith('_'))
      .map((s) => ({ name: s.name, kind: s.kind, line: s.startLine }));
    const rawImports = extractImports(item.full, text);

    nextFiles[item.rel] = {
      mtimeMs: item.stat.mtimeMs,
      size: item.stat.size,
      lines: outline.totalLines,
      symbols,
      rawImports,
    };
    totalSymbols += symbols.length;
    if (item.isUpdate) updated++;
    else added++;
  }

  const prevKeys = Object.keys(prevFiles);
  const removed = prevKeys.filter((k) => !Object.prototype.hasOwnProperty.call(nextFiles, k)).length;
  const dirty = !existing || Boolean(opts.force) || added > 0 || updated > 0 || removed > 0 || !fs.existsSync(paths.mdPath);

  if (dirty) computeDependencyGraph(nextFiles, paths.root);

  const mapData = dirty
    ? {
        version: 2,
        root: '.',
        generatedAt: new Date().toISOString(),
        gitHead: getGitHead(paths.root),
        project: detectProjectMeta(paths.root, candidates),
        ignoreGaps: detectIgnoreGaps(paths.root),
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
  const scoreEntry = ([rel, info]) => {
    let score = (info.importedBy || 0) * 4 + (PRIORITY_DIR_RE.test(rel) ? 2 : 0);
    if (TEST_FILE_RE.test(rel) && queryTerms.length === 0) score -= 1;
    const lowRel = rel.toLowerCase();
    const symNames = (info.symbols || []).map((s) => s.name.toLowerCase());
    for (const q of queryTerms) {
      if (lowRel.includes(q)) score += 10;
      if (symNames.some((n) => n.includes(q))) score += 12;
    }
    return score;
  };

  entries.sort((a, b) => scoreEntry(b) - scoreEntry(a) || a[0].localeCompare(b[0]));

  const dirGroups = new Map();
  for (const [rel, info] of entries) {
    const dir = (path.dirname(rel) === '.' ? '.' : path.dirname(rel)).replace(/\\/g, '/');
    const arr = dirGroups.get(dir) || [];
    arr.push({ file: path.basename(rel), symbols: info.symbols || [], importedBy: info.importedBy || 0, testFile: info.testFile });
    dirGroups.set(dir, arr);
  }

  const stackTag = data.project && data.project.stack && data.project.stack.length ? ` [${data.project.stack.join(',')}]` : '';
  const hubs = entries
    .filter(([, i]) => (i.importedBy || 0) > 0)
    .sort((a, b) => (b[1].importedBy || 0) - (a[1].importedBy || 0))
    .slice(0, 4)
    .map(([rel, i]) => `${rel}(${i.importedBy})`);

  const lines = [`cached map: ${entries.length} files${stackTag} (.define/map.md)`];
  if (hubs.length) lines.push(`hubs: ${hubs.join(', ')}`);
  let used = lines.join('\n').length;
  let skippedDirs = 0;

  for (const [dir, items] of dirGroups) {
    const parts = [];
    for (const item of items.slice(0, 8)) {
      const syms = item.symbols
        .slice(0, items.length > 5 ? 3 : 6)
        .map((s) => `${s.name}:${s.line}`)
        .join(', ');
      const tag = item.importedBy > 0 ? `*${item.importedBy}` : '';
      parts.push(syms ? `${item.file}${tag}[${syms}]` : `${item.file}${tag}`);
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
  applyIgnoreFixes,
  computeDependencyGraph,
  detectIgnoreGaps,
  formatCompactMap,
  formatMarkdownMap,
  getMapPaths,
  getPersistentMap,
  resolveImportSpec,
  syncRepoMap,
};
