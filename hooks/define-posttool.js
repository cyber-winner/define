#!/usr/bin/env node
'use strict';

const {
  detectHost,
  getDefaultMode,
  getProjectRoot,
  readMode,
  updateStats,
} = require('../lib/config');
const { emitPostTool, readStdinJson } = require('./define-runtime');

function getResponseSize(payload) {
  const raw =
    payload.tool_response ??
    payload.tool_output ??
    payload.toolResult ??
    payload.result ??
    '';
  if (typeof raw === 'string') return raw.length;
  try {
    return JSON.stringify(raw).length;
  } catch {
    return 0;
  }
}

async function main() {
  const payload = await readStdinJson();
  const host = detectHost(payload);
  const projectRoot = getProjectRoot(payload);
  const mode = readMode(host, projectRoot) || getDefaultMode();

  if (mode === 'off') {
    emitPostTool(host, '');
    return;
  }

  const toolName = String(payload.tool_name || payload.toolName || (payload.toolCall && payload.toolCall.name) || '');
  const size = getResponseSize(payload);
  let shouldNudge = false;

  updateStats(host, projectRoot, (s) => {
    s.toolCallsObserved = (s.toolCallsObserved || 0) + 1;
    if (size > 12000 && !toolName.startsWith('define_') && !toolName.includes('__define_')) {
      const last = s.lastNudgeCall || 0;
      if (s.toolCallsObserved - last >= 4) {
        s.largeOutputNudges = (s.largeOutputNudges || 0) + 1;
        s.lastNudgeCall = s.toolCallsObserved;
        shouldNudge = true;
      }
    }
    return s;
  });

  if (host === 'antigravity') {
    emitPostTool(host, '');
    return;
  }

  if (shouldNudge) {
    const estTok = Math.round(size / 4);
    emitPostTool(
      host,
      `DEFINE: last ${toolName || 'tool'} output was ~${estTok} tokens. Prefer define_slice, define_run, or quiet flags (-q/--stat/-n 20) to save context.`
    );
    return;
  }

  emitPostTool(host, '');
}

main().then(() => process.exit(0)).catch(() => process.exit(0));
