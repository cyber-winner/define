#!/usr/bin/env node
'use strict';

const { applyIgnoreFixes, getPersistentMap, syncRepoMap } = require('../lib/repomap');

const args = process.argv.slice(2);
let root = process.cwd();
let query = '';
let budget = 2400;
let refresh = false;
let fixIgnore = false;

for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--refresh' || a === '-r') refresh = true;
  else if (a === '--fix-ignore') fixIgnore = true;
  else if (a === '--query' || a === '-q') query = args[++i] || '';
  else if (a === '--budget' || a === '-b') budget = Number(args[++i]) || budget;
  else if (!a.startsWith('-')) root = a;
}

if (fixIgnore) {
  const fixed = applyIgnoreFixes(root);
  if (fixed.added.length) {
    process.stdout.write(`Added ignore rules (${fixed.added.join(', ')}) to ${fixed.updatedFiles.join(', ')}\n`);
  }
}

const res = syncRepoMap(root, { force: refresh, write: true });
const out = getPersistentMap(root, { query, budget, save: true, refresh: false });
process.stdout.write(out + '\n');
process.stderr.write(`Wrote ${res.paths.mdPath} and ${res.paths.jsonPath}\n`);
