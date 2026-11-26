#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { createHash } = require('crypto');

const DEFAULT_MODE = 'balanced';
const VALID_MODES = ['off', 'light', 'balanced', 'strict'];

function normalizeMode(mode) {
  if (typeof mode !== 'string') return null;
  const v = mode.trim().toLowerCase();
  if (v === 'lite') return 'light';
  if (v === 'full') return 'balanced';
  if (v === 'ultra') return 'strict';
  return VALID_MODES.includes(v) ? v : null;
}

function isDeactivationPhrase(text) {
  const t = String(text || '').trim().toLowerCase().replace(/[.!?\s]+$/, '');
  return t === 'stop define' || t === 'disable define' || t === 'define off';
}

function detectHost(payload = {}, env = process.env) {
  if (payload && (payload.conversationId || payload.workspacePaths || payload.toolCall)) {
    return 'antigravity';
  }
  const eventName = payload && payload.hook_event_name;
  if (
    env.GEMINI_CLI ||
    env.GEMINI_PROJECT_DIR ||
    env.EXTENSION_PATH ||
    eventName === 'BeforeTool' ||
    eventName === 'AfterTool' ||
    eventName === 'BeforeAgent'
  ) {
    return 'gemini';
  }
  if (
    env.COPILOT_PLUGIN_DATA ||
    (env.PLUGIN_ROOT && !env.CLAUDE_PLUGIN_ROOT) ||
    (payload && (payload.toolName !== undefined || payload.toolArgs !== undefined))
  ) {
    return 'copilot';
  }
  if (
    env.PLUGIN_DATA ||
    (env.CLAUDE_PLUGIN_DATA && env.CLAUDE_PLUGIN_DATA.includes('.codex')) ||
    (env.CLAUDE_PLUGIN_ROOT && env.CLAUDE_PLUGIN_ROOT.includes('.codex'))
  ) {
    return 'codex';
  }
  return 'claude';
}

function getConfigDir(env = process.env) {
  if (env.DEFINE_CONFIG_DIR) return env.DEFINE_CONFIG_DIR;
  if (env.XDG_CONFIG_HOME) return path.join(env.XDG_CONFIG_HOME, 'define');
  if (process.platform === 'win32') {
    return path.join(env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'define');
  }
  return path.join(os.homedir(), '.config', 'define');
}

function getConfigPath(env = process.env) {
  return path.join(getConfigDir(env), 'config.json');
}

function getStateDir(host, env = process.env) {
  if (env.DEFINE_STATE_DIR) return env.DEFINE_STATE_DIR;
  if (host === 'codex') {
    return env.PLUGIN_DATA || env.CLAUDE_PLUGIN_DATA || path.join(os.homedir(), '.codex', 'define-state');
  }
  if (host === 'copilot') {
    return env.COPILOT_PLUGIN_DATA || path.join(os.homedir(), '.copilot', 'define-state');
  }
  if (host === 'gemini') {
    return path.join(os.homedir(), '.gemini', 'define-state');
  }
  if (host === 'antigravity') {
    return path.join(os.homedir(), '.gemini', 'define-state');
  }
  return path.join(env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'define-state');
}

function getProjectRoot(payload = {}, env = process.env) {
  if (payload && Array.isArray(payload.workspacePaths) && payload.workspacePaths[0]) {
    return payload.workspacePaths[0];
  }
  if (payload && typeof payload.cwd === 'string' && payload.cwd) {
    return payload.cwd;
  }
  return env.CLAUDE_PROJECT_DIR || env.GEMINI_PROJECT_DIR || env.CODEX_PROJECT_DIR || process.cwd();
}

function getStateFiles(host, projectRoot, env = process.env) {
  const dir = getStateDir(host, env);
  const shared = path.join(dir, 'mode.txt');
  const stats = path.join(dir, 'stats.json');
  const root = (projectRoot || '').trim();
  if (!root) return { shared, project: null, stats };
  const hash = createHash('sha256').update(path.normalize(root)).digest('hex').slice(0, 16);
  return {
    shared,
    project: path.join(dir, 'projects', `${hash}.mode`),
    stats: path.join(dir, 'projects', `${hash}.stats.json`),
  };
}

function readJsonSafe(filePath, fallback) {
  try {
    const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function getDefaultMode(env = process.env) {
  const envMode = normalizeMode(env.DEFINE_DEFAULT_MODE);
  if (envMode) return envMode;
  const cfg = readJsonSafe(getConfigPath(env), {});
  const cfgMode = normalizeMode(cfg.defaultMode);
  return cfgMode || DEFAULT_MODE;
}

function writeDefaultMode(mode, env = process.env) {
  const normalized = normalizeMode(mode);
  if (!normalized) return null;
  const cfgPath = getConfigPath(env);
  fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
  const cfg = readJsonSafe(cfgPath, {});
  cfg.defaultMode = normalized;
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n', 'utf8');
  return normalized;
}

function readMode(host, projectRoot, env = process.env) {
  const files = getStateFiles(host, projectRoot, env);
  for (const candidate of [files.project, files.shared]) {
    if (!candidate) continue;
    try {
      const m = normalizeMode(fs.readFileSync(candidate, 'utf8'));
      if (m) return m;
    } catch {
      // Ignore missing state
    }
  }
  return null;
}

function setMode(mode, host, projectRoot, env = process.env) {
  const normalized = normalizeMode(mode);
  if (!normalized) return null;
  const files = getStateFiles(host, projectRoot, env);
  for (const target of [files.project, files.shared]) {
    if (!target) continue;
    try {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, normalized, 'utf8');
    } catch {
      // Best-effort persistence
    }
  }
  return normalized;
}

function clearMode(host, projectRoot, env = process.env) {
  return setMode('off', host, projectRoot, env);
}

function readStats(host, projectRoot, env = process.env) {
  const files = getStateFiles(host, projectRoot, env);
  return readJsonSafe(files.stats, {
    blockedReads: 0,
    blockedCommands: 0,
    largeOutputNudges: 0,
    estimatedCharsSaved: 0,
    toolCallsObserved: 0,
    lastNudgeCall: 0,
  });
}

function updateStats(host, projectRoot, updater, env = process.env) {
  const files = getStateFiles(host, projectRoot, env);
  const current = readStats(host, projectRoot, env);
  const next = updater({ ...current }) || current;
  try {
    fs.mkdirSync(path.dirname(files.stats), { recursive: true });
    fs.writeFileSync(files.stats, JSON.stringify(next, null, 2) + '\n', 'utf8');
  } catch {
    // Non-fatal
  }
  return next;
}

module.exports = {
  DEFAULT_MODE,
  VALID_MODES,
  clearMode,
  detectHost,
  getConfigDir,
  getConfigPath,
  getDefaultMode,
  getProjectRoot,
  getStateDir,
  isDeactivationPhrase,
  normalizeMode,
  readMode,
  readStats,
  setMode,
  updateStats,
  writeDefaultMode,
};
