#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const MAX_FILES = 4000;
const MAX_WALK_DEPTH = 7;
const MAX_READ_BYTES = 1024 * 1024;
const DEFAULT_SLICE_LIMIT = 180;
const HARD_SLICE_LIMIT = 300;

const SKIP_DIR_RE = /(^|\/)(node_modules|\.git|dist|build|out|vendor|venv|\.venv|__pycache__|coverage|\.next|\.nuxt|\.svelte-kit|target|tmp|\.cache|\.turbo)(\/|$)/;
const TEST_OR_GEN_RE = /(^|\/)(test_[^/]*|[^/]*(_test|\.test|\.spec|\.gen|\.min|\.bundle|\.d)\.[a-z0-9]+|package-lock\.json|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|uv\.lock|poetry\.lock)$/i;
const LOCK_OR_MIN_RE = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|uv\.lock|poetry\.lock|composer\.lock|Gemfile\.lock|[^/]*\.(min\.js|min\.css|bundle\.js|map))$/i;
const SRC_EXT_RE = /\.(js|jsx|mjs|cjs|ts|tsx|mts|cts|py|go|rs|java|kt|kts|cs|php|rb|swift|c|h|cc|cpp|hpp|md|json|yaml|yml|toml|sh|bash|zsh)$/i;
const PRIORITY_DIR_RE = /(^|\/)(src|lib|core|app|api|routes?|services?|controllers?|models?|utils?|helpers?|hooks?|mcp|components?|cmd|pkg|internal)(\/|$)/i;

const EXT_LANG = {
  js: 'js', jsx: 'js', mjs: 'js', cjs: 'js',
  ts: 'js', tsx: 'js', mts: 'js', cts: 'js',
  py: 'py',
  go: 'go',
  rs: 'rs',
  rb: 'rb',
  java: 'brace', kt: 'brace', kts: 'brace', cs: 'brace', php: 'brace', swift: 'brace',
  c: 'brace', h: 'brace', cc: 'brace', cpp: 'brace', hpp: 'brace',
  sh: 'sh', bash: 'sh', zsh: 'sh',
  md: 'md',
  json: 'json',
  yaml: 'yaml', yml: 'yaml',
  toml: 'toml',
};

function isInsideRoot(root, candidate) {
  const rel = path.relative(path.resolve(root), path.resolve(candidate));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function resolveTargetPath(filePath, root = process.cwd()) {
  if (!filePath || typeof filePath !== 'string' || filePath.includes('\0')) {
    throw new Error('Invalid file path');
  }
  const abs = path.isAbsolute(filePath) ? path.resolve(filePath) : path.resolve(root, filePath);
  return abs;
}

function isLockOrMinified(filePath) {
  const norm = String(filePath || '').replace(/\\/g, '/');
  return LOCK_OR_MIN_RE.test(norm);
}

function isBinaryBuffer(buf) {
  const len = Math.min(buf.length, 4096);
  for (let i = 0; i < len; i++) {
    if (buf[i] === 0) return true;
  }
  return false;
}

function listProjectFiles(root = process.cwd()) {
  const absRoot = path.resolve(root);
  try {
    const out = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
      cwd: absRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 2500,
      maxBuffer: 32 * 1024 * 1024,
    });
    const list = out.split(/\r?\n/).filter(Boolean).slice(0, MAX_FILES * 4);
    if (list.length > 0) return list;
  } catch {
    // Fallback to filesystem walk when not a git repo
  }

  const out = [];
  function walk(dir, depth) {
    if (depth > MAX_WALK_DEPTH || out.length >= MAX_FILES * 4) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (ent.name === '.git' || ent.name === 'node_modules') continue;
      if (ent.name.startsWith('.') && ent.name !== '.github' && ent.name !== '.agents') continue;
      const full = path.join(dir, ent.name);
      const rel = path.relative(absRoot, full).replace(/\\/g, '/');
      if (ent.isDirectory()) {
        if (!SKIP_DIR_RE.test(rel + '/')) walk(full, depth + 1);
      } else if (ent.isFile()) {
        out.push(rel);
      }
      if (out.length >= MAX_FILES * 4) break;
    }
  }
  walk(absRoot, 0);
  return out;
}

function countBraceDelta(line) {
  let delta = 0;
  let inSingle = false;
  let inDouble = false;
  let inBacktick = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    const prev = i > 0 ? line[i - 1] : '';
    if (ch === '/' && line[i + 1] === '/' && !inSingle && !inDouble && !inBacktick) break;
    if (ch === '#' && !inSingle && !inDouble && !inBacktick) break;
    if (ch === "'" && !inDouble && !inBacktick && prev !== '\\') inSingle = !inSingle;
    else if (ch === '"' && !inSingle && !inBacktick && prev !== '\\') inDouble = !inDouble;
    else if (ch === '`' && !inSingle && !inDouble && prev !== '\\') inBacktick = !inBacktick;
    else if (!inSingle && !inDouble && !inBacktick) {
      if (ch === '{') delta++;
      else if (ch === '}') delta--;
    }
  }
  return delta;
}

function findBraceEnd(lines, startIdx) {
  let depth = 0;
  let opened = false;
  for (let i = startIdx; i < lines.length; i++) {
    const line = lines[i];
    const delta = countBraceDelta(line);
    if (!opened && line.includes('{')) opened = true;
    depth += delta;
    if (opened && depth <= 0) return i + 1;
    if (!opened && i > startIdx + 3 && /;\s*$/.test(line)) return i + 1;
  }
  return Math.min(lines.length, startIdx + 1);
}

function findIndentEnd(lines, startIdx) {
  const baseIndent = (lines[startIdx].match(/^(\s*)/) || ['', ''])[1].length;
  let endIdx = startIdx;
  for (let i = startIdx + 1; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const indent = (lines[i].match(/^(\s*)/) || ['', ''])[1].length;
    if (indent <= baseIndent) break;
    endIdx = i;
  }
  return endIdx + 1;
}

function matchSymbolLine(line, lang) {
  const t = line.trim();
  if (!t || t.startsWith('//') || t.startsWith('/*') || t.startsWith('*')) return null;

  if (lang === 'js') {
    let m;
    if ((m = line.match(/^\s*(?:export\s+(?:default\s+)?)?(?:async\s+)?function\*?\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)?/))) {
      const params = m[2] ? m[2].trim() : '';
      return { kind: 'fn', name: m[1], sig: `${m[1]}(${params})`, block: 'brace' };
    }
    if ((m = line.match(/^\s*(?:export\s+(?:default\s+)?)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/))) {
      return { kind: 'class', name: m[1], sig: m[1], block: 'brace' };
    }
    if ((m = line.match(/^\s*(?:export\s+)?(interface|type|enum)\s+([A-Za-z_$][\w$]*)/))) {
      return { kind: m[1], name: m[2], sig: m[2], block: 'brace' };
    }
    if ((m = line.match(/^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)(?:\s*:[^=]+)?\s*=\s*(?:async\s+)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/))) {
      return { kind: 'fn', name: m[1], sig: `${m[1]}=>()`, block: 'brace' };
    }
    if ((m = line.match(/^\s*export\s+(?:const|let|var)\s+([A-Za-z_$][\w$]*)\b/))) {
      return { kind: 'const', name: m[1], sig: m[1], block: 'brace' };
    }
    if ((m = line.match(/^\s{2,6}(?:async\s+)?([A-Za-z_$][\w$]*)\s*\(([^)]*)\)\s*\{/))) {
      if (!/^(if|for|while|switch|catch|constructor|return)$/.test(m[1])) {
        return { kind: 'method', name: m[1], sig: `${m[1]}(${m[2].trim()})`, block: 'brace' };
      }
    }
    return null;
  }

  if (lang === 'py') {
    let m;
    if ((m = line.match(/^\s*class\s+([A-Za-z_]\w*)/))) {
      return { kind: 'class', name: m[1], sig: m[1], block: 'indent' };
    }
    if ((m = line.match(/^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/))) {
      return { kind: 'def', name: m[1], sig: `${m[1]}(${m[2].trim()})`, block: 'indent' };
    }
    return null;
  }

  if (lang === 'go') {
    let m;
    if ((m = line.match(/^func\s+(?:\(([^)]+)\)\s*)?([A-Za-z_]\w*)\s*\(([^)]*)\)/))) {
      const recv = m[1] ? `(${m[1].trim()}) ` : '';
      return { kind: 'func', name: m[2], sig: `${recv}${m[2]}(${m[3].trim()})`, block: 'brace' };
    }
    if ((m = line.match(/^type\s+([A-Za-z_]\w*)\s+(struct|interface)\b/))) {
      return { kind: m[2], name: m[1], sig: m[1], block: 'brace' };
    }
    return null;
  }

  if (lang === 'rs') {
    let m;
    if ((m = line.match(/^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+([A-Za-z_]\w*)\s*[<(]/))) {
      return { kind: 'fn', name: m[1], sig: `${m[1]}()`, block: 'brace' };
    }
    if ((m = line.match(/^\s*(?:pub(?:\([^)]*\))?\s+)?(struct|enum|trait|mod)\s+([A-Za-z_]\w*)/))) {
      return { kind: m[1], name: m[2], sig: m[2], block: 'brace' };
    }
    if ((m = line.match(/^\s*impl(?:<[^>]+>)?\s+([A-Za-z_][\w:<>,\s]*?)\s*\{/))) {
      return { kind: 'impl', name: m[1].trim(), sig: m[1].trim(), block: 'brace' };
    }
    return null;
  }

  if (lang === 'rb') {
    let m;
    if ((m = line.match(/^\s*(class|module)\s+([A-Za-z_][\w:]*)/))) {
      return { kind: m[1], name: m[2], sig: m[2], block: 'line' };
    }
    if ((m = line.match(/^\s*def\s+([A-Za-z_][\w.!?=]*)/))) {
      return { kind: 'def', name: m[1], sig: m[1], block: 'line' };
    }
    return null;
  }

  if (lang === 'brace') {
    let m;
    if ((m = line.match(/^\s*(?:public|private|protected|internal|static|final|abstract|export|\s)*\b(class|interface|struct|enum|record|trait)\s+([A-Za-z_]\w*)/))) {
      return { kind: m[1], name: m[2], sig: m[2], block: 'brace' };
    }
    if ((m = line.match(/^\s*(?:[A-Za-z_][\w<>[\]*&\s]+\s+)([A-Za-z_]\w*)\s*\(([^)]*)\)\s*(?:\{|const|override|throws)?/))) {
      if (!/^(if|for|while|switch|catch|return|sizeof|else)$/.test(m[1])) {
        return { kind: 'fn', name: m[1], sig: `${m[1]}(${m[2].trim()})`, block: 'brace' };
      }
    }
    return null;
  }

  if (lang === 'sh') {
    const m = line.match(/^\s*(?:function\s+)?([A-Za-z_][\w-]*)\s*\(\)\s*\{/);
    if (m) return { kind: 'fn', name: m[1], sig: m[1], block: 'brace' };
    return null;
  }

  if (lang === 'md') {
    const m = line.match(/^(#{1,4})\s+(.+?)\s*$/);
    if (m) return { kind: `h${m[1].length}`, name: m[2], sig: m[2], block: 'line' };
    return null;
  }

  if (lang === 'json') {
    const m = line.match(/^\s{2}"([^"]+)"\s*:/);
    if (m) return { kind: 'key', name: m[1], sig: m[1], block: 'brace' };
    return null;
  }

  if (lang === 'yaml' || lang === 'toml') {
    const m = lang === 'toml' ? line.match(/^\[([^\]]+)\]/) : line.match(/^([A-Za-z_][\w.-]*)\s*:/);
    if (m) return { kind: 'key', name: m[1], sig: m[1], block: 'line' };
    return null;
  }

  return null;
}

const PY_AST_SCRIPT = path.resolve(__dirname, '..', 'native', 'define_py', 'ast_extract.py');
const EXT = process.platform === 'win32' ? '.exe' : '';
const GO_AST_BIN = path.resolve(__dirname, '..', 'bin', 'native', `define-go${EXT}`);
const FAST_AST_BIN = path.resolve(__dirname, '..', 'bin', 'native', `define-fast${EXT}`);

let pythonBinCache;

function findPythonBin() {
  if (pythonBinCache !== undefined) return pythonBinCache;
  for (const bin of ['python3', 'python']) {
    try {
      execFileSync(bin, ['-c', 'import ast'], { stdio: 'ignore', timeout: 1200 });
      pythonBinCache = bin;
      return bin;
    } catch {
      // Try next
    }
  }
  pythonBinCache = null;
  return null;
}

function tryExtractPythonAst(text, maxSymbols = 80) {
  const bin = findPythonBin();
  if (!bin || !fs.existsSync(PY_AST_SCRIPT)) return null;
  try {
    const raw = execFileSync(bin, [PY_AST_SCRIPT, '-', String(maxSymbols)], {
      input: text,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'ignore'],
      timeout: 2500,
    });
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.error || !Array.isArray(parsed.symbols)) return null;
    return {
      totalLines: parsed.totalLines || text.split(/\r?\n/).length,
      bytes: Buffer.byteLength(text, 'utf8'),
      symbols: parsed.symbols,
      imports: parsed.imports || [],
      backend: 'python-ast',
    };
  } catch {
    return null;
  }
}

function batchParsePythonAst(absPaths) {
  const bin = findPythonBin();
  if (!bin || !fs.existsSync(PY_AST_SCRIPT) || !absPaths.length) return {};
  try {
    const raw = execFileSync(bin, [PY_AST_SCRIPT, 'batch'], {
      input: JSON.stringify(absPaths),
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'ignore'],
      timeout: 8000,
      maxBuffer: 16 * 1024 * 1024,
    });
    return JSON.parse(raw) || {};
  } catch {
    return {};
  }
}

function tryExtractGoAst(text, maxSymbols = 80) {
  if (!fs.existsSync(GO_AST_BIN)) return null;
  try {
    const raw = execFileSync(GO_AST_BIN, ['-', String(maxSymbols)], {
      input: text,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'ignore'],
      timeout: 2000,
    });
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.error || !Array.isArray(parsed.symbols)) return null;
    return {
      totalLines: parsed.totalLines || text.split(/\r?\n/).length,
      bytes: Buffer.byteLength(text, 'utf8'),
      symbols: parsed.symbols,
      imports: parsed.imports || [],
      backend: 'go-ast',
    };
  } catch {
    return null;
  }
}

function batchParseGoAst(absPaths) {
  if (!fs.existsSync(GO_AST_BIN) || !absPaths.length) return {};
  try {
    const raw = execFileSync(GO_AST_BIN, ['batch'], {
      input: JSON.stringify(absPaths),
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'ignore'],
      timeout: 8000,
      maxBuffer: 16 * 1024 * 1024,
    });
    return JSON.parse(raw) || {};
  } catch {
    return {};
  }
}

function tryExtractNativeAst(filePath, text, maxSymbols = 80) {
  if (process.env.DEFINE_NATIVE === '0' || !fs.existsSync(FAST_AST_BIN)) return null;
  try {
    const raw = execFileSync(FAST_AST_BIN, ['ast', '-', String(maxSymbols), path.basename(filePath)], {
      input: text,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'ignore'],
      timeout: 2000,
    });
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.symbols)) return null;
    return {
      totalLines: parsed.totalLines || text.split(/\r?\n/).length,
      bytes: Buffer.byteLength(text, 'utf8'),
      symbols: parsed.symbols,
      imports: parsed.imports || [],
      backend: 'rust-lexer',
    };
  } catch {
    return null;
  }
}

function batchParseNativeAst(absPaths) {
  if (process.env.DEFINE_NATIVE === '0' || !fs.existsSync(FAST_AST_BIN) || !absPaths.length) return {};
  try {
    const raw = execFileSync(FAST_AST_BIN, ['ast-batch'], {
      input: JSON.stringify(absPaths),
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'ignore'],
      timeout: 8000,
      maxBuffer: 16 * 1024 * 1024,
    });
    return JSON.parse(raw) || {};
  } catch {
    return {};
  }
}

function tryExtractTsAst(filePath, text, root = process.cwd(), maxSymbols = 80) {
  let ts;
  try {
    const resolved = require.resolve('typescript', { paths: [root, process.cwd()] });
    ts = require(resolved);
  } catch {
    return null;
  }
  try {
    const sf = ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, true);
    const symbols = [];
    const lineOf = (pos) => sf.getLineAndCharacterOfPosition(pos).line + 1;
    const pushSym = (kind, name, node, sig) => {
      if (!name || symbols.length >= maxSymbols) return;
      symbols.push({
        kind,
        name,
        signature: (sig || name).slice(0, 90),
        startLine: lineOf(node.getStart(sf)),
        endLine: lineOf(node.getEnd()),
      });
    };

    function visit(node) {
      if (symbols.length >= maxSymbols) return;
      if (ts.isFunctionDeclaration(node) && node.name) {
        const params = node.parameters.map((p) => p.name.getText(sf)).join(', ');
        pushSym('fn', node.name.text, node, `${node.name.text}(${params})`);
      } else if (ts.isClassDeclaration(node) && node.name) {
        pushSym('class', node.name.text, node, node.name.text);
        for (const mem of node.members) {
          if (ts.isMethodDeclaration(mem) && mem.name) {
            const mName = mem.name.getText(sf);
            const params = mem.parameters.map((p) => p.name.getText(sf)).join(', ');
            pushSym('method', mName, mem, `${mName}(${params})`);
          }
        }
        return;
      } else if (ts.isInterfaceDeclaration(node)) {
        pushSym('interface', node.name.text, node, node.name.text);
      } else if (ts.isTypeAliasDeclaration(node)) {
        pushSym('type', node.name.text, node, node.name.text);
      } else if (ts.isEnumDeclaration(node)) {
        pushSym('enum', node.name.text, node, node.name.text);
      } else if (ts.isVariableStatement(node)) {
        for (const decl of node.declarationList.declarations) {
          if (decl.name && ts.isIdentifier(decl.name) && decl.initializer) {
            const isFn = ts.isArrowFunction(decl.initializer) || ts.isFunctionExpression(decl.initializer);
            const isExported = (node.modifiers || []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
            if (isFn || isExported) {
              pushSym(isFn ? 'fn' : 'const', decl.name.text, node, isFn ? `${decl.name.text}=>()` : decl.name.text);
            }
          }
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(sf);
    return {
      totalLines: sf.getLineAndCharacterOfPosition(text.length).line + 1,
      bytes: Buffer.byteLength(text, 'utf8'),
      symbols,
      backend: 'ts-ast',
    };
  } catch {
    return null;
  }
}

function extractOutlineFromText(filePath, text, maxSymbols = 80, opts = {}) {
  const ext = path.extname(filePath).slice(1).toLowerCase();
  const lang = EXT_LANG[ext] || 'js';

  if (opts.ast && process.env.DEFINE_AST !== '0') {
    if (lang === 'py') {
      const pyAst = tryExtractPythonAst(text, maxSymbols);
      if (pyAst) return pyAst;
    } else if (lang === 'go') {
      const goAst = tryExtractGoAst(text, maxSymbols);
      if (goAst) return { ...goAst, symbols: goAst.symbols.slice(0, maxSymbols) };
    } else if (lang === 'js') {
      const tsAst = tryExtractTsAst(filePath, text, opts.root, maxSymbols);
      if (tsAst) return tsAst;
      const rustLex = tryExtractNativeAst(filePath, text, maxSymbols);
      if (rustLex) return rustLex;
    } else if (lang === 'rs' || lang === 'brace' || lang === 'rb') {
      const rustLex = tryExtractNativeAst(filePath, text, maxSymbols);
      if (rustLex) return rustLex;
    }
  }

  const lines = text.split(/\r?\n/);
  const symbols = [];

  for (let i = 0; i < lines.length; i++) {
    const match = matchSymbolLine(lines[i], lang);
    if (!match) continue;
    let startLine = i + 1;
    // Attach preceding Python decorators (@...) so slices capture full annotated definition
    if (lang === 'py') {
      while (startLine > 1 && /^\s*@/.test(lines[startLine - 2])) {
        startLine--;
      }
    }
    let endLine = i + 1;
    if (match.block === 'brace') {
      endLine = findBraceEnd(lines, i);
    } else if (match.block === 'indent') {
      endLine = findIndentEnd(lines, i);
    }
    symbols.push({
      kind: match.kind,
      name: match.name,
      signature: match.sig.length > 90 ? match.sig.slice(0, 87) + '...' : match.sig,
      startLine,
      endLine,
    });
    if (symbols.length >= maxSymbols) break;
  }

  // Close markdown section ranges to the line before the next heading of <= level
  if (lang === 'md' && symbols.length > 0) {
    for (let i = 0; i < symbols.length; i++) {
      const level = Number(symbols[i].kind.slice(1)) || 1;
      let nextBoundary = lines.length;
      for (let j = i + 1; j < symbols.length; j++) {
        const nextLevel = Number(symbols[j].kind.slice(1)) || 1;
        if (nextLevel <= level) {
          nextBoundary = symbols[j].startLine - 1;
          break;
        }
      }
      symbols[i].endLine = Math.max(symbols[i].startLine, nextBoundary);
    }
  }

  return {
    totalLines: lines.length,
    bytes: Buffer.byteLength(text, 'utf8'),
    symbols,
    backend: 'regex',
  };
}

function extractImports(filePath, text) {
  const ext = path.extname(filePath).slice(1).toLowerCase();
  const lang = EXT_LANG[ext] || 'js';
  const specs = new Set();

  if (lang === 'js') {
    for (const re of [
      /(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g,
      /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
      /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    ]) {
      for (const m of text.matchAll(re)) specs.add(m[1]);
    }
  } else if (lang === 'py') {
    for (const m of text.matchAll(/^\s*from\s+(\.+[A-Za-z0-9_.]*|[A-Za-z0-9_.]+)\s+import\b/gm)) {
      specs.add(m[1]);
    }
    for (const m of text.matchAll(/^\s*import\s+([A-Za-z0-9_.]+)/gm)) {
      specs.add(m[1]);
    }
  } else if (lang === 'go') {
    for (const m of text.matchAll(/^\s*(?:import\s+(?:[A-Za-z_]\w*\s+)?|[\t ]+[A-Za-z_.]*\s*)"([^"]+)"/gm)) {
      specs.add(m[1]);
    }
  } else if (lang === 'rs') {
    for (const m of text.matchAll(/^\s*(?:pub\s+)?mod\s+([A-Za-z_]\w*)\s*;/gm)) {
      specs.add(`mod:${m[1]}`);
    }
    for (const m of text.matchAll(/^\s*(?:pub\s+)?use\s+(crate|super|self)::([A-Za-z0-9_:]+)/gm)) {
      specs.add(`${m[1]}::${m[2]}`);
    }
  } else if (lang === 'brace') {
    for (const m of text.matchAll(/^\s*#include\s+"([^"]+)"/gm)) {
      specs.add(`./${m[1].replace(/^\.\//, '')}`);
    }
  }
  return [...specs];
}

function readTextSafe(filePath) {
  const stat = fs.statSync(filePath);
  if (!stat.isFile()) throw new Error(`Not a file: ${filePath}`);
  if (stat.size > MAX_READ_BYTES * 4) {
    throw new Error(`File too large (${Math.round(stat.size / 1024)}KB). Use define_search or head/tail.`);
  }
  const buf = fs.readFileSync(filePath);
  if (isBinaryBuffer(buf)) {
    throw new Error(`Binary file (${stat.size} bytes): ${filePath}`);
  }
  return buf.toString('utf8');
}

function formatOutline(filePath, outline, root = process.cwd()) {
  const rel = (path.relative(root, filePath) || filePath).replace(/\\/g, '/');
  const estRawTokens = Math.ceil(outline.bytes / 4);
  const header = `${rel} (${outline.totalLines} lines, ~${estRawTokens} tok raw)`;
  if (outline.symbols.length === 0) {
    return `${header}\n(no structural symbols matched; read a bounded slice)`;
  }
  const rows = outline.symbols.map((s) => `L${s.startLine}-${s.endLine} [${s.kind}] ${s.signature}`);
  return `${header}\n${rows.join('\n')}`;
}

function getOutline(filePath, opts = {}) {
  const root = opts.root || process.cwd();
  const abs = resolveTargetPath(filePath, root);
  const text = readTextSafe(abs);
  const outline = extractOutlineFromText(abs, text, opts.maxSymbols || 80, {
    ast: opts.ast !== false,
    root,
  });
  return { path: abs, ...outline, formatted: formatOutline(abs, outline, root) };
}

function readSlice(filePath, opts = {}) {
  const root = opts.root || process.cwd();
  const abs = resolveTargetPath(filePath, root);
  const text = readTextSafe(abs);
  const lines = text.split(/\r?\n/);
  const totalLines = lines.length;
  const context = Math.max(0, Math.min(Number(opts.context) || 0, 30));

  let start = Number(opts.startLine) || 1;
  let end = Number(opts.endLine) || Math.min(totalLines, start + DEFAULT_SLICE_LIMIT - 1);

  if (opts.symbol) {
    const outline = extractOutlineFromText(abs, text, 2000, { ast: opts.ast !== false, root });
    const needle = String(opts.symbol).trim().toLowerCase();
    const exact = outline.symbols.find((s) => s.name.toLowerCase() === needle);
    const partial = exact || outline.symbols.find((s) => s.name.toLowerCase().includes(needle));
    if (!partial) {
      const hint = { ...outline, symbols: outline.symbols.slice(0, 30) };
      return {
        path: abs,
        totalLines,
        startLine: 1,
        endLine: 0,
        formatted: `${path.relative(root, abs).replace(/\\/g, '/')} (${totalLines} lines): symbol "${opts.symbol}" not found.\n${formatOutline(abs, hint, root)}`,
      };
    }
    start = Math.max(1, partial.startLine - context);
    end = Math.min(totalLines, partial.endLine + context);
  } else {
    start = Math.max(1, start);
    end = Math.min(totalLines, end);
  }

  let truncated = false;
  if (end - start + 1 > HARD_SLICE_LIMIT) {
    end = start + HARD_SLICE_LIMIT - 1;
    truncated = true;
  }

  const sliceLines = [];
  for (let i = start - 1; i < end; i++) {
    const lineText = lines[i].length > 300 ? lines[i].slice(0, 297) + '...' : lines[i];
    sliceLines.push(`L${i + 1}: ${lineText}`);
  }
  const rel = path.relative(root, abs) || abs;
  const note = truncated ? `\n[capped at ${HARD_SLICE_LIMIT} lines; pass start_line=${end + 1} for more]` : '';
  return {
    path: abs,
    totalLines,
    startLine: start,
    endLine: end,
    formatted: `${rel}:${start}-${end} (of ${totalLines})\n${sliceLines.join('\n')}${note}`,
  };
}

function buildRepoMap(opts = {}) {
  const root = path.resolve(opts.root || process.cwd());
  const budget = Math.max(400, Math.min(Number(opts.budget) || 2200, 8000));
  const queryTerms = String(opts.query || '')
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 2);

  const allFiles = listProjectFiles(root);
  const candidates = allFiles
    .filter((f) => SRC_EXT_RE.test(f) && !SKIP_DIR_RE.test(f) && !TEST_OR_GEN_RE.test(f))
    .slice(0, MAX_FILES);

  if (candidates.length === 0) {
    return allFiles.length
      ? `root: ${root} (${allFiles.length} files, no recognized source files)`
      : `root: ${root} (empty)`;
  }

  const scoreFile = (f) => {
    let score = PRIORITY_DIR_RE.test(f) ? 2 : 0;
    const low = f.toLowerCase();
    for (const q of queryTerms) {
      if (low.includes(q)) score += 10;
    }
    return score;
  };

  candidates.sort((a, b) => scoreFile(b) - scoreFile(a) || a.localeCompare(b));

  const dirGroups = new Map();
  for (const rel of candidates) {
    const full = path.join(root, rel);
    let text;
    try {
      const stat = fs.lstatSync(full);
      if (!stat.isFile() || stat.size > 256 * 1024) continue;
      text = fs.readFileSync(full, 'utf8').slice(0, 32768);
    } catch {
      continue;
    }
    const outline = extractOutlineFromText(full, text, 25);
    const names = [];
    for (const sym of outline.symbols) {
      if (sym.name.startsWith('_')) continue;
      if (!names.includes(sym.name)) names.push(`${sym.name}:${sym.startLine}`);
    }
    const dir = (path.dirname(rel) === '.' ? '.' : path.dirname(rel)).replace(/\\/g, '/');
    const entry = { file: path.basename(rel), names, match: scoreFile(rel) };
    const existing = dirGroups.get(dir) || [];
    existing.push(entry);
    dirGroups.set(dir, existing);
  }

  const lines = [`map: ${root} (${allFiles.length} files)`];
  let used = lines[0].length;
  let skippedDirs = 0;

  for (const [dir, entries] of dirGroups) {
    const parts = [];
    for (const e of entries.slice(0, 8)) {
      const syms = e.names.slice(0, entries.length > 5 ? 3 : 6).join(', ');
      parts.push(syms ? `${e.file}[${syms}]` : e.file);
    }
    if (entries.length > 8) parts.push(`+${entries.length - 8}`);
    const line = `${dir}/: ${parts.join(' | ')}`;
    if (used + line.length + 1 > budget) {
      skippedDirs++;
      continue;
    }
    lines.push(line);
    used += line.length + 1;
  }

  if (skippedDirs > 0) lines.push(`(${skippedDirs} more dirs; pass query or path to narrow)`);
  return lines.join('\n');
}

function searchCode(pattern, opts = {}) {
  if (!pattern || typeof pattern !== 'string') throw new Error('pattern is required');
  const root = path.resolve(opts.root || process.cwd());
  const target = opts.path ? resolveTargetPath(opts.path, root) : root;
  const maxMatches = Math.max(1, Math.min(Number(opts.maxMatches) || 40, 120));

  let rgWorked = false;
  let rawLines = [];
  try {
    const args = ['--line-number', '--no-heading', '--color=never', '--max-count=8', '--max-columns=180'];
    if (opts.glob) args.push('--glob', String(opts.glob));
    args.push('--', pattern, target);
    const out = execFileSync('rg', args, {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 5000,
      maxBuffer: 8 * 1024 * 1024,
    });
    rgWorked = true;
    rawLines = out.split(/\r?\n/).filter(Boolean);
  } catch (err) {
    // rg exits 1 on no match, >1 or ENOENT on error
    if (err && err.status === 1) {
      return `0 matches for ${JSON.stringify(pattern)}`;
    }
    rgWorked = false;
  }

  if (!rgWorked) {
    let re;
    try {
      re = new RegExp(pattern, 'i');
    } catch {
      re = null;
    }
    const base = fs.statSync(target).isFile() ? [path.relative(root, target)] : listProjectFiles(target).map((f) => path.relative(root, path.join(target, f)));
    for (const rel of base) {
      if (SKIP_DIR_RE.test(rel) || LOCK_OR_MIN_RE.test(rel)) continue;
      if (opts.glob && !rel.endsWith(opts.glob.replace(/^\*/, ''))) continue;
      const full = path.resolve(root, rel);
      let text;
      try {
        const st = fs.statSync(full);
        if (!st.isFile() || st.size > 512 * 1024) continue;
        const buf = fs.readFileSync(full);
        if (isBinaryBuffer(buf)) continue;
        text = buf.toString('utf8');
      } catch {
        continue;
      }
      const lines = text.split(/\r?\n/);
      let perFile = 0;
      for (let i = 0; i < lines.length; i++) {
        const hit = re ? re.test(lines[i]) : lines[i].includes(pattern);
        if (hit) {
          const snippet = lines[i].trim().slice(0, 160);
          rawLines.push(`${rel}:${i + 1}:${snippet}`);
          perFile++;
          if (perFile >= 8 || rawLines.length >= maxMatches * 2) break;
        }
      }
      if (rawLines.length >= maxMatches * 2) break;
    }
  }

  if (rawLines.length === 0) return `0 matches for ${JSON.stringify(pattern)}`;

  const grouped = new Map();
  let shown = 0;
  for (const line of rawLines) {
    if (shown >= maxMatches) break;
    const m = line.match(/^(.+?):(\d+):(.*)$/);
    if (!m) continue;
    const file = (path.isAbsolute(m[1]) ? (path.relative(root, m[1]) || m[1]) : m[1]).replace(/\\/g, '/');
    const entry = `L${m[2]}: ${m[3].trim().slice(0, 150)}`;
    const list = grouped.get(file) || [];
    list.push(entry);
    grouped.set(file, list);
    shown++;
  }

  const out = [];
  for (const [file, items] of grouped) {
    out.push(`${file}\n  ${items.join('\n  ')}`);
  }
  if (rawLines.length > shown) {
    out.push(`[showing ${shown} of ${rawLines.length}+ matches; narrow path or glob]`);
  }
  return out.join('\n');
}

module.exports = {
  batchParseGoAst,
  batchParseNativeAst,
  batchParsePythonAst,
  buildRepoMap,
  extractImports,
  extractOutlineFromText,
  formatOutline,
  getOutline,
  isInsideRoot,
  isLockOrMinified,
  listProjectFiles,
  readSlice,
  resolveTargetPath,
  searchCode,
};
