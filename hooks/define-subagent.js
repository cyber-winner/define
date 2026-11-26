#!/usr/bin/env node
'use strict';

const {
  detectHost,
  getDefaultMode,
  getProjectRoot,
  readMode,
} = require('../lib/config');
const { getSubagentDirective } = require('../lib/instructions');
const { emitSubagentStart, readStdinJson } = require('./define-runtime');

async function main() {
  const payload = await readStdinJson();
  const host = detectHost(payload);
  const projectRoot = getProjectRoot(payload);
  const mode = readMode(host, projectRoot) || getDefaultMode();

  if (mode === 'off') {
    emitSubagentStart(host, '');
    return;
  }

  emitSubagentStart(host, getSubagentDirective(mode));
}

main().then(() => process.exit(0)).catch(() => process.exit(0));
