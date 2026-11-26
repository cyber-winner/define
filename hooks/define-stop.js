#!/usr/bin/env node
'use strict';

const {
  detectHost,
  getProjectRoot,
  updateStats,
} = require('../lib/config');
const { parseTranscriptTelemetry } = require('../lib/telemetry');
const { readStdinJson, writeJson } = require('./define-runtime');

async function main() {
  const payload = await readStdinJson();
  const host = detectHost(payload);
  const projectRoot = getProjectRoot(payload);
  const transcriptPath = payload.transcript_path || payload.transcriptPath || '';

  if (transcriptPath) {
    const tel = parseTranscriptTelemetry(transcriptPath);
    if (tel.turns > 0 || tel.defineToolCalls > 0 || tel.rawToolCalls > 0) {
      updateStats(host, projectRoot, (s) => {
        s.apiTurns = tel.turns;
        s.apiInputTokens = tel.inputTokens;
        s.apiCacheReadTokens = tel.cacheReadTokens;
        s.apiOutputTokens = tel.outputTokens;
        s.defineToolCalls = tel.defineToolCalls;
        s.rawToolCalls = tel.rawToolCalls;
        return s;
      });
    }
  }
  writeJson({});
}

main().then(() => process.exit(0)).catch(() => process.exit(0));
