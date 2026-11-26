#!/usr/bin/env node
'use strict';

const {
  detectHost,
  getDefaultMode,
  getProjectRoot,
  readMode,
  setMode,
} = require('../lib/config');
const { getDefineInstructions } = require('../lib/instructions');
const { getPersistentMap } = require('../lib/repomap');
const { emitSessionStart, readStdinJson } = require('./define-runtime');

async function main() {
  const payload = await readStdinJson();
  const host = detectHost(payload);
  const projectRoot = getProjectRoot(payload);

  const isCompact = payload.source === 'compact';
  const mode = isCompact ? (readMode(host, projectRoot) || getDefaultMode()) : getDefaultMode();
  setMode(mode, host, projectRoot);

  if (mode === 'off') {
    emitSessionStart(host, '');
    return;
  }

  let context = getDefineInstructions(mode);
  if (process.env.DEFINE_MAP !== '0') {
    try {
      const map = getPersistentMap(projectRoot, { budget: 1800 });
      if (map) context += '\n\n' + map;
    } catch {
      // Non-fatal if cwd cannot be mapped
    }
  }

  emitSessionStart(host, context);
}

main().then(() => process.exit(0)).catch(() => process.exit(0));
