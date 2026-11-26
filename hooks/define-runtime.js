#!/usr/bin/env node
'use strict';

const fs = require('fs');

function readStdinJson(timeoutMs = 1200) {
  return new Promise((resolve) => {
    let raw = '';
    let settled = false;

    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const clean = raw.replace(/^\uFEFF/, '').trim();
      if (!clean) return resolve({});
      try {
        const parsed = JSON.parse(clean);
        resolve(parsed && typeof parsed === 'object' ? parsed : {});
      } catch {
        resolve({});
      }
    };

    const timer = setTimeout(finish, timeoutMs);
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => {
      raw += chunk;
    });
    process.stdin.on('end', finish);
    process.stdin.on('error', finish);
  });
}

function writeOut(text) {
  try {
    fs.writeSync(1, text);
  } catch {
    // Ignore EPIPE when host closes stdout
  }
}

function writeJson(obj) {
  writeOut(JSON.stringify(obj));
}

function emitSessionStart(host, context) {
  if (!context) {
    if (host === 'antigravity') return writeJson({ injectSteps: [] });
    return writeJson({});
  }
  if (host === 'antigravity') {
    return writeJson({
      injectSteps: [{ systemMessage: { systemMessage: context } }],
    });
  }
  if (host === 'copilot') {
    return writeJson({ additionalContext: context });
  }
  if (host === 'gemini' || host === 'codex') {
    return writeJson({
      hookSpecificOutput: {
        hookEventName: 'SessionStart',
        additionalContext: context,
      },
    });
  }
  // Claude Code accepts plain text or hookSpecificOutput JSON on SessionStart
  return writeJson({
    hookSpecificOutput: {
      hookEventName: 'SessionStart',
      additionalContext: context,
    },
  });
}

function emitUserPrompt(host, context) {
  if (!context) return writeJson({});
  if (host === 'copilot') return writeJson({ additionalContext: context });
  const eventName = host === 'gemini' ? 'BeforeAgent' : 'UserPromptSubmit';
  return writeJson({
    hookSpecificOutput: {
      hookEventName: eventName,
      additionalContext: context,
    },
  });
}

function emitSubagentStart(host, context) {
  if (!context) return writeJson({});
  return writeJson({
    hookSpecificOutput: {
      hookEventName: 'SubagentStart',
      additionalContext: context,
    },
  });
}

function emitPreTool(host, { decision = 'allow', reason = '', additionalContext = '', updatedInput = null } = {}) {
  const isDeny = decision === 'deny';

  if (host === 'antigravity') {
    if (isDeny) return writeJson({ decision: 'deny', reason: reason || 'Blocked by DEFINE token guard.' });
    if (updatedInput) return writeJson({ decision: 'allow', overwrite: updatedInput });
    return writeJson({ decision: 'allow' });
  }

  if (host === 'gemini') {
    if (isDeny) return writeJson({ decision: 'deny', reason: reason || 'Blocked by DEFINE token guard.' });
    if (updatedInput || additionalContext) {
      const hookSpecificOutput = {};
      if (updatedInput) hookSpecificOutput.tool_input = updatedInput;
      if (additionalContext) hookSpecificOutput.additionalContext = additionalContext;
      return writeJson({ decision: 'allow', hookSpecificOutput });
    }
    return writeJson({});
  }

  if (host === 'copilot') {
    if (isDeny) {
      return writeJson({
        permissionDecision: 'deny',
        permissionDecisionReason: reason || 'Blocked by DEFINE token guard.',
      });
    }
    const out = { permissionDecision: 'allow' };
    if (updatedInput) out.modifiedArgs = updatedInput;
    if (additionalContext) out.additionalContext = additionalContext;
    return writeJson(out);
  }

  if (host === 'codex') {
    // Codex rejects permissionDecision: "allow" and updatedInput; omit them when allowing
    if (isDeny) {
      return writeJson({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: reason || 'Blocked by DEFINE token guard.',
        },
      });
    }
    if (additionalContext) {
      return writeJson({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          additionalContext,
        },
      });
    }
    return writeJson({});
  }

  // Claude Code
  if (isDeny) {
    return writeJson({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: reason || 'Blocked by DEFINE token guard.',
      },
    });
  }
  if (updatedInput || additionalContext) {
    const hookSpecificOutput = {
      hookEventName: 'PreToolUse',
      permissionDecision: 'allow',
    };
    if (updatedInput) hookSpecificOutput.updatedInput = updatedInput;
    if (additionalContext) hookSpecificOutput.additionalContext = additionalContext;
    return writeJson({ hookSpecificOutput });
  }
  return writeJson({});
}

function emitPostTool(host, additionalContext = '') {
  if (host === 'antigravity') return writeJson({});
  if (!additionalContext) return writeJson({});
  if (host === 'copilot') return writeJson({ additionalContext });
  return writeJson({
    hookSpecificOutput: {
      hookEventName: host === 'gemini' ? 'AfterTool' : 'PostToolUse',
      additionalContext,
    },
  });
}

module.exports = {
  emitPostTool,
  emitPreTool,
  emitSessionStart,
  emitSubagentStart,
  emitUserPrompt,
  readStdinJson,
  writeJson,
};
