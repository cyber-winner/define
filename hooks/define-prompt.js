#!/usr/bin/env node
'use strict';

const {
  clearMode,
  detectHost,
  getDefaultMode,
  getProjectRoot,
  isDeactivationPhrase,
  normalizeMode,
  readMode,
  readStats,
  setMode,
  writeDefaultMode,
} = require('../lib/config');
const { getDefineInstructions } = require('../lib/instructions');
const { emitUserPrompt, readStdinJson } = require('./define-runtime');

async function main() {
  const payload = await readStdinJson();
  const host = detectHost(payload);
  const projectRoot = getProjectRoot(payload);
  const rawPrompt = String(payload.prompt || payload.userPrompt || '').trim();
  const lower = rawPrompt.toLowerCase();

  if (isDeactivationPhrase(lower)) {
    clearMode(host, projectRoot);
    emitUserPrompt(host, 'DEFINE MODE OFF for this project session.');
    return;
  }

  const cmdMatch = lower.match(/^[/@$](?:define:)?define(?:\s+(.*))?$/);
  if (!cmdMatch) {
    emitUserPrompt(host, '');
    return;
  }

  const tokens = (cmdMatch[1] || '').trim().split(/\s+/).filter(Boolean);
  const arg = tokens[0] || '';
  const arg2 = tokens[1] || '';

  if (arg === 'stats') {
    const s = readStats(host, projectRoot);
    const estTok = Math.round((s.estimatedCharsSaved || 0) / 4);
    const current = readMode(host, projectRoot) || getDefaultMode();
    emitUserPrompt(
      host,
      `DEFINE STATS (mode=${current}): blockedReads=${s.blockedReads}, blockedCommands=${s.blockedCommands}, largeOutputNudges=${s.largeOutputNudges}, toolCallsObserved=${s.toolCallsObserved}, estTokensSaved~=${estTok}. Report in 1 concise line.`
    );
    return;
  }

  if (arg === 'default') {
    const nextDefault = normalizeMode(arg2);
    if (!nextDefault) {
      emitUserPrompt(host, 'DEFINE: specify `/define default <strict|balanced|light|off>`.');
      return;
    }
    writeDefaultMode(nextDefault);
    emitUserPrompt(host, `DEFINE DEFAULT SAVED: new sessions start in "${nextDefault}". Confirm in 1 line.`);
    return;
  }

  const requested = normalizeMode(arg);
  if (requested === 'off') {
    clearMode(host, projectRoot);
    emitUserPrompt(host, 'DEFINE MODE OFF for this project session.');
    return;
  }

  if (requested) {
    setMode(requested, host, projectRoot);
    const body = host === 'codex' ? `\n\n${getDefineInstructions(requested)}` : '';
    emitUserPrompt(host, `DEFINE MODE SET: ${requested}.${body}`);
    return;
  }

  if (!arg) {
    const live = readMode(host, projectRoot);
    const active = live && live !== 'off' ? live : getDefaultMode() === 'off' ? 'balanced' : getDefaultMode();
    setMode(active, host, projectRoot);
    emitUserPrompt(host, `DEFINE ACTIVE: ${active}. Switch with /define [strict|balanced|light|off|stats].`);
    return;
  }

  emitUserPrompt(host, '');
}

main().then(() => process.exit(0)).catch(() => process.exit(0));
