#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const {
  detectHost,
  getDefaultMode,
  getProjectRoot,
  readMode,
  updateStats,
} = require('../lib/config');
const {
  extractOutlineFromText,
  formatOutline,
  isLockOrMinified,
} = require('../lib/symbols');
const { emitPreTool, readStdinJson } = require('./define-runtime');

function extractToolCall(payload) {
  if (payload && payload.toolCall && typeof payload.toolCall === 'object') {
    return {
      name: String(payload.toolCall.name || ''),
      args: payload.toolCall.args && typeof payload.toolCall.args === 'object' ? payload.toolCall.args : {},
    };
  }
  const name = String(payload.tool_name || payload.toolName || '');
  let args = payload.tool_input ?? payload.toolArgs ?? {};
  if (typeof args === 'string') {
    try {
      args = JSON.parse(args);
    } catch {
      args = {};
    }
  }
  return { name, args: args && typeof args === 'object' ? args : {} };
}

function getFileReadInfo(args) {
  const filePath =
    args.file_path ||
    args.path ||
    args.Path ||
    args.absolute_path ||
    args.target_file ||
    '';
  const hasRange =
    args.offset != null ||
    args.limit != null ||
    args.start_line != null ||
    args.end_line != null ||
    args.StartLine != null ||
    args.EndLine != null ||
    args.view_range != null ||
    args.line_range != null;
  return { filePath: String(filePath || ''), hasRange };
}

function getShellCommand(args) {
  return String(args.command || args.CommandLine || args.cmd || '').trim();
}

function getShellArgKey(args) {
  if (args.CommandLine !== undefined) return 'CommandLine';
  if (args.cmd !== undefined) return 'cmd';
  return 'command';
}

const CONDENSE_SCRIPT = path.resolve(__dirname, '..', 'scripts', 'condense.js');
const CONDENSABLE_CMD_RE = /^\s*(?:npm\s+test\b|npx\s+(?:vitest|jest|mocha)\b|(?:vitest|jest|pytest|mocha)\b|go\s+test\b|cargo\s+test\b|node\s+--test\b|git\s+(?:--no-pager\s+)?diff\b)/;

function maybeRewriteShellCommand(command, args, mode, host) {
  if (!command || host === 'codex' || args.IsDaemon) return null;
  if (/[|;&><`\n]|\$\(/.test(command)) return null;
  if (command.includes('scripts/condense.js') || command.includes('define-condense')) return null;

  const key = getShellArgKey(args);
  let rewritten = null;

  // Always add safe pagination limits to bare git log / git diff
  if (/^\s*git\s+log\s*$/.test(command)) {
    rewritten = 'git --no-pager log -n 20 --oneline';
  } else if (/^\s*git\s+diff\b/.test(command) && !/--no-pager|--stat|--name-only|--quiet/.test(command)) {
    rewritten = command.replace(/^\s*git\s+/, 'git --no-pager ');
  }

  const autoCondense =
    process.env.DEFINE_AUTO_CONDENSE !== '0' &&
    (mode === 'strict' || process.env.DEFINE_AUTO_CONDENSE === '1');

  if (autoCondense && CONDENSABLE_CMD_RE.test(rewritten || command) && fs.existsSync(CONDENSE_SCRIPT)) {
    const target = rewritten || command;
    const quotedScript = JSON.stringify(CONDENSE_SCRIPT);
    rewritten = `node ${quotedScript} -- ${target}`;
  }

  if (!rewritten || rewritten === command) return null;
  return { ...args, [key]: rewritten };
}

function resolveFilePath(filePath, projectRoot) {
  if (!filePath || filePath.includes('\0')) return null;
  return path.isAbsolute(filePath) ? path.resolve(filePath) : path.resolve(projectRoot, filePath);
}

function inspectLargeFile(absPath, projectRoot, maxLines) {
  let stat;
  try {
    stat = fs.statSync(absPath);
    if (!stat.isFile()) return null;
  } catch {
    return null;
  }

  const rel = path.relative(projectRoot, absPath) || absPath;
  if (isLockOrMinified(absPath) && stat.size > 8192) {
    return {
      action: 'deny',
      savedChars: stat.size,
      reason: `DEFINE guard: ${rel} is a lockfile/generated artifact (${Math.round(stat.size / 1024)}KB). Use define_search / rg or bounded lines instead of reading the whole file.`,
    };
  }

  if (stat.size > 2 * 1024 * 1024) {
    return {
      action: 'deny',
      savedChars: Math.min(stat.size, 200000),
      reason: `DEFINE guard: ${rel} is ${Math.round(stat.size / 1024)}KB. Use define_search / rg or bounded line slices.`,
    };
  }

  let buf;
  try {
    buf = fs.readFileSync(absPath);
  } catch {
    return null;
  }
  for (let i = 0; i < Math.min(buf.length, 2048); i++) {
    if (buf[i] === 0) return null;
  }

  const text = buf.toString('utf8');
  const outline = extractOutlineFromText(absPath, text, 24);
  if (outline.totalLines > maxLines) {
    const formatted = formatOutline(absPath, outline, projectRoot);
    return {
      action: 'deny',
      savedChars: text.length,
      reason: `DEFINE guard: ${rel} has ${outline.totalLines} lines (~${Math.ceil(text.length / 4)} tok). Read only the needed symbol/range with define_slice or bounded line numbers:\n${formatted}`,
    };
  }
  if (outline.totalLines > 250) {
    return {
      action: 'tip',
      savedChars: 0,
      tip: `DEFINE: ${rel} has ${outline.totalLines} lines; prefer define_outline + define_slice for targeted edits.`,
    };
  }
  return null;
}

function checkShellTokenBomb(command, projectRoot, mode) {
  if (!command) return null;

  // 1. Plain `cat <single-file>` without pipes/redirection
  const catMatch = command.match(/^\s*cat\s+(?:-n\s+)?(?:"([^"]+)"|'([^']+)'|([^\s|;&><`]+))\s*$/);
  if (catMatch) {
    const target = catMatch[1] || catMatch[2] || catMatch[3];
    const abs = resolveFilePath(target, projectRoot);
    if (abs) {
      const limit = mode === 'strict' ? 220 : 450;
      const check = inspectLargeFile(abs, projectRoot, limit);
      if (check && check.action === 'deny') {
        return {
          action: 'deny',
          savedChars: check.savedChars,
          reason: check.reason.replace('bounded line numbers', "sed -n 'start,endp' or define_slice"),
        };
      }
    }
  }

  // 2. Unbounded `find` without -maxdepth or node_modules/.git exclusion
  if (
    /^\s*find\s+(?:\.|\/|\S+)/.test(command) &&
    !/[|;&]/.test(command) &&
    !/-maxdepth\b/.test(command) &&
    !/node_modules|\.git/.test(command)
  ) {
    const hasHeavyDir =
      fs.existsSync(path.join(projectRoot, 'node_modules')) ||
      fs.existsSync(path.join(projectRoot, '.git'));
    if (hasHeavyDir) {
      return {
        action: 'deny',
        savedChars: 24000,
        reason: "DEFINE guard: unbounded `find` risks traversing .git/node_modules. Use `rg --files`, `git ls-files`, `define_map`, or add `-maxdepth` / `-not -path '*/node_modules/*'`.",
      };
    }
  }

  // 3. Unbounded recursive grep in strict mode
  if (
    mode === 'strict' &&
    /^\s*grep\s+-[a-zA-Z]*[rR]/.test(command) &&
    !/--exclude-dir/.test(command)
  ) {
    return {
      action: 'deny',
      savedChars: 16000,
      reason: 'DEFINE guard (strict): use `rg -n`, `define_search`, or pass `--exclude-dir=node_modules --exclude-dir=.git`.',
    };
  }

  return null;
}

async function main() {
  const payload = await readStdinJson();
  const host = detectHost(payload);
  const projectRoot = getProjectRoot(payload);
  const mode = readMode(host, projectRoot) || getDefaultMode();

  if (mode === 'off') {
    emitPreTool(host, { decision: 'allow' });
    return;
  }

  const { name, args } = extractToolCall(payload);
  const toolLower = name.toLowerCase();

  // Read tool checks
  if (/^(read|read_file|view_file|view)$/.test(toolLower)) {
    const { filePath, hasRange } = getFileReadInfo(args);
    if (!hasRange && filePath) {
      const abs = resolveFilePath(filePath, projectRoot);
      if (abs) {
        const limit = mode === 'strict' ? 250 : mode === 'balanced' ? 600 : Infinity;
        const result = inspectLargeFile(abs, projectRoot, limit);
        if (result && result.action === 'deny') {
          updateStats(host, projectRoot, (s) => {
            s.blockedReads = (s.blockedReads || 0) + 1;
            s.estimatedCharsSaved = (s.estimatedCharsSaved || 0) + (result.savedChars || 0);
            return s;
          });
          emitPreTool(host, { decision: 'deny', reason: result.reason });
          return;
        }
        if (result && result.action === 'tip') {
          emitPreTool(host, { decision: 'allow', additionalContext: result.tip });
          return;
        }
      }
    }
    emitPreTool(host, { decision: 'allow' });
    return;
  }

  // Shell tool checks
  if (/^(bash|run_command|run_shell_command|shell|exec_command)$/.test(toolLower) && mode !== 'light') {
    const command = getShellCommand(args);
    const check = checkShellTokenBomb(command, projectRoot, mode);
    if (check && check.action === 'deny') {
      updateStats(host, projectRoot, (s) => {
        s.blockedCommands = (s.blockedCommands || 0) + 1;
        s.estimatedCharsSaved = (s.estimatedCharsSaved || 0) + (check.savedChars || 0);
        return s;
      });
      emitPreTool(host, { decision: 'deny', reason: check.reason });
      return;
    }
    const updatedInput = maybeRewriteShellCommand(command, args, mode, host);
    if (updatedInput) {
      updateStats(host, projectRoot, (s) => {
        s.rewrittenCommands = (s.rewrittenCommands || 0) + 1;
        return s;
      });
      emitPreTool(host, { decision: 'allow', updatedInput });
      return;
    }
  }

  // Grep tool without head_limit in strict mode
  if (mode === 'strict' && toolLower === 'grep' && args.head_limit == null) {
    emitPreTool(host, {
      decision: 'allow',
      additionalContext: 'DEFINE (strict): set head_limit on Grep or use define_search (capped at 40 hits).',
    });
    return;
  }

  emitPreTool(host, { decision: 'allow' });
}

main().then(() => process.exit(0)).catch(() => process.exit(0));
