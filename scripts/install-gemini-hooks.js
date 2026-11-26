#!/usr/bin/env node
'use strict';

// Installs DEFINE's Gemini CLI hooks (SessionStart, BeforeAgent, BeforeTool, AfterTool)
// into an installed Gemini extension folder or ~/.gemini/settings.json without shipping
// a conflicting hooks/hooks.json at the Claude Code plugin root.

const fs = require('fs');
const path = require('path');
const os = require('os');

const REPO_ROOT = path.resolve(__dirname, '..');
const SRC_HOOKS = path.join(REPO_ROOT, 'hooks', 'gemini-hooks.json');

function installToExtension(extDir) {
  const destDir = path.join(extDir, 'hooks');
  fs.mkdirSync(destDir, { recursive: true });
  const content = fs.readFileSync(SRC_HOOKS, 'utf8').replace(/\$\{extensionPath\}/g, REPO_ROOT);
  fs.writeFileSync(path.join(destDir, 'hooks.json'), content, 'utf8');
  return path.join(destDir, 'hooks.json');
}

function installToSettings(settingsPath) {
  let cfg = {};
  try {
    cfg = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
  } catch {
    cfg = {};
  }
  const parsed = JSON.parse(fs.readFileSync(SRC_HOOKS, 'utf8').replace(/\$\{extensionPath\}/g, REPO_ROOT));
  cfg.hooks = { ...(cfg.hooks || {}), ...parsed.hooks };
  fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
  fs.writeFileSync(settingsPath, JSON.stringify(cfg, null, 2) + '\n', 'utf8');
  return settingsPath;
}

if (require.main === module) {
  const geminiDir = process.env.GEMINI_CLI_HOME || path.join(os.homedir(), '.gemini');
  const extDir = path.join(geminiDir, 'extensions', 'define');
  if (fs.existsSync(extDir)) {
    const out = installToExtension(extDir);
    process.stdout.write(`Installed Gemini hooks to ${out}\n`);
  } else {
    const out = installToSettings(path.join(geminiDir, 'settings.json'));
    process.stdout.write(`Installed Gemini hooks to ${out}\n`);
  }
}

module.exports = { installToExtension, installToSettings };
