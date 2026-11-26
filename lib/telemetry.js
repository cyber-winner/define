#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { createHash } = require('crypto');
const { getStateDir } = require('./config');

const MAX_TAIL_BYTES = 512 * 1024;

function getHandoffPath(host, projectRoot, env = process.env) {
  const dir = getStateDir(host, env);
  const hash = createHash('sha256').update(path.normalize(projectRoot || process.cwd())).digest('hex').slice(0, 16);
  return path.join(dir, 'projects', `${hash}.handoff.md`);
}

function readTailText(filePath, maxBytes = MAX_TAIL_BYTES) {
  const stat = fs.statSync(filePath);
  const size = stat.size;
  if (size <= maxBytes) return fs.readFileSync(filePath, 'utf8');
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.alloc(maxBytes);
    fs.readSync(fd, buf, 0, maxBytes, size - maxBytes);
    const str = buf.toString('utf8');
    const nl = str.indexOf('\n');
    return nl >= 0 ? str.slice(nl + 1) : str;
  } finally {
    fs.closeSync(fd);
  }
}

function parseTranscriptTelemetry(transcriptPath) {
  const out = {
    turns: 0,
    inputTokens: 0,
    cacheReadTokens: 0,
    outputTokens: 0,
    defineToolCalls: 0,
    rawToolCalls: 0,
    touchedFiles: [],
    lastError: '',
  };
  if (!transcriptPath || !fs.existsSync(transcriptPath)) return out;

  let text;
  try {
    text = readTailText(transcriptPath);
  } catch {
    return out;
  }

  const touched = new Set();
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let obj;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }

    // Extract API token usage across Claude Code / Codex / Antigravity transcript shapes
    const usage =
      (obj.message && obj.message.usage) ||
      obj.usage ||
      (obj.payload && obj.payload.usage) ||
      (obj.tokenUsage) ||
      null;
    if (usage && typeof usage === 'object') {
      out.turns++;
      out.inputTokens += Number(usage.input_tokens ?? usage.inputTokens ?? 0) || 0;
      out.cacheReadTokens += Number(usage.cache_read_input_tokens ?? usage.cachedInputTokens ?? usage.cache_read_tokens ?? 0) || 0;
      out.outputTokens += Number(usage.output_tokens ?? usage.outputTokens ?? 0) || 0;
    }

    // Tool call inspection (Claude content[], Antigravity tool_calls[], Codex payload)
    const toolCalls = [];
    if (Array.isArray(obj.tool_calls)) toolCalls.push(...obj.tool_calls);
    if (obj.message && Array.isArray(obj.message.content)) {
      for (const blk of obj.message.content) {
        if (blk && blk.type === 'tool_use') toolCalls.push({ name: blk.name, args: blk.input });
      }
    }
    if (obj.type === 'function_call' && obj.name) {
      toolCalls.push({ name: obj.name, args: obj.arguments });
    }

    for (const tc of toolCalls) {
      const name = String(tc.name || '');
      if (!name) continue;
      if (name.includes('define_')) out.defineToolCalls++;
      else out.rawToolCalls++;

      let args = tc.args ?? tc.arguments ?? {};
      if (typeof args === 'string') {
        try { args = JSON.parse(args); } catch { args = {}; }
      }
      if (/(write|edit|patch|replace)/i.test(name) && args && typeof args === 'object') {
        const p = args.file_path || args.path || args.Path || args.target_file;
        if (p) touched.add(String(p));
      }
    }

    if (obj.status === 'ERROR' || (typeof obj.error === 'string' && obj.error)) {
      out.lastError = String(obj.error || obj.content || '').slice(0, 160);
    }
  }

  out.touchedFiles = [...touched].slice(-12);
  return out;
}

function getModifiedGitFiles(projectRoot) {
  try {
    return execFileSync('git', ['status', '--short'], {
      cwd: projectRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 1500,
    })
      .split(/\r?\n/)
      .filter(Boolean)
      .slice(0, 12);
  } catch {
    return [];
  }
}

function buildHandoffSummary({ mode, projectRoot, transcriptPath }) {
  const telemetry = parseTranscriptTelemetry(transcriptPath);
  const gitModified = getModifiedGitFiles(projectRoot);
  const lines = [`COMPACT HANDOFF (define=${mode})`];
  if (gitModified.length) lines.push(`Git dirty: ${gitModified.join(' | ')}`);
  if (telemetry.touchedFiles.length) lines.push(`Recently edited: ${telemetry.touchedFiles.join(', ')}`);
  if (telemetry.lastError) lines.push(`Last error: ${telemetry.lastError}`);
  if (fs.existsSync(path.join(projectRoot, '.define', 'map.md'))) {
    lines.push('Repo map cached at .define/map.md — do not re-scan whole files.');
  }
  return lines.join('\n');
}

function saveHandoff(host, projectRoot, summary, env = process.env) {
  const file = getHandoffPath(host, projectRoot, env);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, summary, 'utf8');
  } catch {
    // Non-fatal
  }
  return file;
}

function consumeHandoff(host, projectRoot, env = process.env) {
  const file = getHandoffPath(host, projectRoot, env);
  try {
    const content = fs.readFileSync(file, 'utf8').trim();
    fs.unlinkSync(file);
    return content;
  } catch {
    return '';
  }
}

module.exports = {
  buildHandoffSummary,
  consumeHandoff,
  getHandoffPath,
  parseTranscriptTelemetry,
  saveHandoff,
};
