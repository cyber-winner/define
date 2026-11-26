#!/usr/bin/env node
'use strict';

const { DEFAULT_MODE, normalizeMode } = require('./config');

const CORE_RULES = [
  '1. LOCATE FIRST: Never read whole files blindly. Use define_map/define_outline/define_search (or rg -n + bounded lines), then read only needed symbols or ranges via define_slice.',
  '2. NO RE-READS: Do not re-read lines already in context unless edited.',
  '3. SILENCE NOISE: Prefer define_run or quiet flags (--no-pager, -q, --tb=short, --stat, -n 20). Never run unbounded `find .`, `cat <large-file>`, or `grep -r` over node_modules/.git/dist.',
  '4. SHORTEST BEST SOLUTION: Skip unrequested features/options; reuse repo helpers, stdlib, native platform features, and installed deps; prefer deletion and the clearest minimal diff without extra wrappers or boilerplate.',
  '5. BEST CODE ON PASS 1: Check callers/tests (`define_search`/`rg`) before editing to fix root causes once. Never sacrifice readability, edge cases, validation, error handling, security, or targeted tests.',
  '6. COMPACT REPLIES: Skip preambles, restating the task, and summarizing diffs you just wrote. Cite file:line. End with verified checks and skipped/risk notes in 1-2 lines.',
  '7. LEAN SUBAGENTS: Delegate only independent multi-step work; pass file:line pointers, never paste large file blocks.',
];

function getDefineInstructions(mode) {
  const m = normalizeMode(mode) || DEFAULT_MODE;
  if (m === 'off') return '';

  const modeLine =
    m === 'strict'
      ? 'MODE=strict: Slice-only reads (>250 lines blocked), quiet/bounded commands only, terse bullet/code replies.'
      : m === 'light'
      ? 'MODE=light: Prefer define_* tools and concise replies; non-blocking guardrails.'
      : 'MODE=balanced: Surgical search->outline->slice, condensed command output, concise replies; never cut safety, edge cases, or tests.';

  return [
    `DEFINE ACTIVE (${m}) — switch via /define [strict|balanced|light|off]`,
    modeLine,
    ...CORE_RULES,
  ].join('\n');
}

function getSubagentDirective(mode) {
  const m = normalizeMode(mode) || DEFAULT_MODE;
  if (m === 'off') return '';
  return `DEFINE (${m}): Use define_search/rg + define_outline/define_slice; avoid full-file reads and noisy commands. Return file:line citations and findings only.`;
}

module.exports = {
  CORE_RULES,
  getDefineInstructions,
  getSubagentDirective,
};
