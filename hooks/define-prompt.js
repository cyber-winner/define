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
const { formatCompactMap, syncRepoMap } = require('../lib/repomap');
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

  // Handle /define-map [query] [--refresh] or /define map ...
  const mapMatch = lower.match(/^[/@$](?:define:)?define-map(?:\s+(.*))?$/);
  const subMapMatch = !mapMatch && lower.match(/^[/@$](?:define:)?define\s+map(?:\s+(.*))?$/);
  if (mapMatch || subMapMatch) {
    const rest = ((mapMatch || subMapMatch)[1] || '').trim();
    const force = /--refresh|-r\b/.test(rest);
    const query = rest.replace(/--refresh|-r\b/g, '').trim();
    const res = syncRepoMap(projectRoot, { force, write: true });
    const compact = formatCompactMap(res.data, { query, budget: 2200 });
    emitUserPrompt(
      host,
      `DEFINE REPO MAP SAVED: ${res.stats.totalFiles} files, ${res.stats.totalSymbols} symbols -> .define/map.md (cached in .define/map.json for automatic reuse in future sessions).\n\n${compact}`
    );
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
    const apiIn = s.apiInputTokens || 0;
    const apiCache = s.apiCacheReadTokens || 0;
    const apiOut = s.apiOutputTokens || 0;
    const totalIn = apiIn + apiCache;
    const cachePct = totalIn > 0 ? Math.round((apiCache / totalIn) * 100) : 0;
    const apiPart = s.apiTurns
      ? `, apiTurns=${s.apiTurns}, apiIn=${apiIn}, cacheHit=${cachePct}%, apiOut=${apiOut}, defineTools=${s.defineToolCalls || 0}/${(s.defineToolCalls || 0) + (s.rawToolCalls || 0)}`
      : '';
    emitUserPrompt(
      host,
      `DEFINE STATS (mode=${current}): blockedReads=${s.blockedReads || 0}, blockedCommands=${s.blockedCommands || 0}, rewrittenCommands=${s.rewrittenCommands || 0}, largeOutputNudges=${s.largeOutputNudges || 0}, estTokensSaved~=${estTok}${apiPart}. Report in 1 concise line.`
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
