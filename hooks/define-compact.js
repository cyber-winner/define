#!/usr/bin/env node
'use strict';

const {
  detectHost,
  getDefaultMode,
  getProjectRoot,
  readMode,
} = require('../lib/config');
const { buildHandoffSummary, saveHandoff } = require('../lib/telemetry');
const { readStdinJson, writeJson } = require('./define-runtime');

async function main() {
  const payload = await readStdinJson();
  const host = detectHost(payload);
  const projectRoot = getProjectRoot(payload);
  const mode = readMode(host, projectRoot) || getDefaultMode();

  if (mode !== 'off') {
    const transcriptPath = payload.transcript_path || payload.transcriptPath || '';
    const summary = buildHandoffSummary({ mode, projectRoot, transcriptPath });
    saveHandoff(host, projectRoot, summary);
  }
  writeJson({});
}

main().then(() => process.exit(0)).catch(() => process.exit(0));
