#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const errors = [];

function checkJson(rel) {
  const full = path.join(ROOT, rel);
  try {
    return JSON.parse(fs.readFileSync(full, 'utf8'));
  } catch (err) {
    errors.push(`Invalid JSON in ${rel}: ${err.message}`);
    return null;
  }
}

const jsonFiles = [
  'plugin.json',
  'hooks.json',
  'mcp_config.json',
  'gemini-extension.json',
  'package.json',
  '.mcp.json',
  '.mcp.copilot.json',
  '.claude-plugin/plugin.json',
  '.claude-plugin/marketplace.json',
  '.codex-plugin/plugin.json',
  '.agents/plugins/marketplace.json',
  '.github/plugin/plugin.json',
  '.github/plugin/marketplace.json',
  'hooks/gemini-hooks.json',
  'hooks/claude-codex-hooks.json',
  'hooks/copilot-hooks.json',
];

for (const f of jsonFiles) checkJson(f);

// Check rule file parity
const ruleFiles = ['AGENTS.md', 'rules/AGENTS.md', '.github/copilot-instructions.md'];
const ruleContents = ruleFiles.map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8'));
for (let i = 1; i < ruleFiles.length; i++) {
  if (ruleContents[i] !== ruleContents[0]) {
    errors.push(`Rule drift: ${ruleFiles[i]} differs from ${ruleFiles[0]}`);
  }
}

// Check skills & commands exist
const expectedSkills = ['define', 'define-map', 'define-slice', 'define-budget', 'define-audit', 'define-help'];
for (const name of expectedSkills) {
  const skillFile = path.join(ROOT, 'skills', name, 'SKILL.md');
  if (!fs.existsSync(skillFile)) errors.push(`Missing skill: ${skillFile}`);
  const mdCmd = path.join(ROOT, 'commands', `${name}.md`);
  const tomlCmd = path.join(ROOT, 'commands', `${name}.toml`);
  if (!fs.existsSync(mdCmd)) errors.push(`Missing markdown command: ${mdCmd}`);
  if (!fs.existsSync(tomlCmd)) errors.push(`Missing TOML command: ${tomlCmd}`);
}

if (errors.length > 0) {
  process.stderr.write(errors.join('\n') + '\n');
  process.exit(1);
}

process.stdout.write(`check-sync OK (${jsonFiles.length} JSON manifests, ${expectedSkills.length} skills/commands, ${ruleFiles.length} synced rule files)\n`);
