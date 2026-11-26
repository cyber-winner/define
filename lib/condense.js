#!/usr/bin/env node
'use strict';

const ANSI_RE = /\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~]|\][^\x07\x1B]*(?:\x07|\x1B\\))/g;
const SPINNER_LINE_RE = /^(?:[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏|/\\-]|\s*(?:added|removed|changed|audited)\s+\d+\s+packages?|\s*\d+%\s+\[?[=>.#-]*\]?|\s*Downloading\b|\s*Resolving\b|\s*Fetching\b|\s*Extracting\b|\s*Progress:)/i;
const PASS_TEST_LINE_RE = /^(?:PASS\s+|✓\s+|✔\s+|ok\s+\d+\b|\s*ok\s+[^\s]+|\.\.\.\s*ok\b|test\s+\S+\s+\.\.\.\s+ok$)/i;
const ERROR_LINE_RE = /(?:FAIL\b|ERROR\b|ERR!|Exception\b|Traceback|AssertionError|TypeError|ReferenceError|SyntaxError|panic:|fatal:|✗|✖|×\s|^\s*at\s+\S+:\d+)/i;

function stripAnsiAndSpinners(raw) {
  const cleaned = String(raw || '').replace(ANSI_RE, '').replace(/\r\n/g, '\n');
  const lines = cleaned.split('\n');
  const out = [];
  for (const line of lines) {
    // Handle standalone \r progress overwrites after CRLF normalization
    const segments = line.replace(/\r$/, '').split('\r');
    const finalSeg = segments[segments.length - 1].replace(/\s+$/, '');
    if (SPINNER_LINE_RE.test(finalSeg.trim())) continue;
    out.push(finalSeg);
  }
  return out;
}

function dedupeRepeatedLines(lines) {
  const out = [];
  let prev = null;
  let count = 0;
  for (const line of lines) {
    if (line === prev && line.trim() !== '') {
      count++;
      continue;
    }
    if (count > 0) {
      out.push(`  ... (repeated ${count} more time${count === 1 ? '' : 's'})`);
      count = 0;
    }
    out.push(line);
    prev = line;
  }
  if (count > 0) {
    out.push(`  ... (repeated ${count} more time${count === 1 ? '' : 's'})`);
  }
  return out;
}

function detectMode(command, lines) {
  const cmd = String(command || '').toLowerCase();
  if (/\bgit\s+(?:--no-pager\s+)?diff\b/.test(cmd) || lines.some((l) => l.startsWith('diff --git '))) {
    return 'diff';
  }
  if (/\b(test|vitest|jest|pytest|mocha|ava|cargo\s+test|go\s+test|node\s+--test)\b/.test(cmd)) {
    return 'test';
  }
  if (/\bgit\s+status\b/.test(cmd)) return 'git-status';
  return 'generic';
}

function condenseDiff(lines, maxLines) {
  const out = [];
  let skipLock = false;
  let skippedFiles = 0;
  for (const line of lines) {
    if (line.startsWith('diff --git ')) {
      const m = line.match(/b\/(.+)$/);
      const file = m ? m[1] : '';
      if (/(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|uv\.lock|\.min\.(js|css)|\.map)$/.test(file)) {
        skipLock = true;
        skippedFiles++;
        out.push(`diff ${file} [generated/lockfile hunk omitted]`);
        continue;
      }
      skipLock = false;
    }
    if (skipLock) continue;
    if (line.startsWith('index ') || line.startsWith('similarity index ')) continue;
    out.push(line);
  }
  if (out.length <= maxLines) return out;
  const head = out.slice(0, Math.floor(maxLines * 0.7));
  const tail = out.slice(-Math.floor(maxLines * 0.25));
  return [...head, `... [${out.length - head.length - tail.length} diff lines omitted; ${skippedFiles} lockfiles skipped] ...`, ...tail];
}

function condenseTest(lines, exitCode, maxLines) {
  const summaryRe = /(Tests?:|Test Suites?:|passed|failed|failing|skipped|assertions|Ran \d+ tests?|FAILED|OK\b|ℹ tests|ℹ pass|ℹ fail)/i;
  if (exitCode === 0) {
    const kept = [];
    let collapsedPass = 0;
    for (const line of lines) {
      const t = line.trim();
      if (!t) continue;
      if (PASS_TEST_LINE_RE.test(t) || /^\s*✔\s/.test(line)) {
        collapsedPass++;
        continue;
      }
      if (summaryRe.test(t) || /warn/i.test(t)) {
        kept.push(line);
      }
    }
    if (kept.length === 0) {
      const tail = lines.filter((l) => l.trim()).slice(-12);
      return collapsedPass ? [`[${collapsedPass} passing test lines collapsed]`, ...tail] : tail;
    }
    const header = collapsedPass ? [`PASS (${collapsedPass} passing lines collapsed)`] : [];
    return [...header, ...kept.slice(-maxLines)];
  }

  // On failure: strip passing lines, keep error blocks + context + summary
  const kept = [];
  let inErrorBlock = 0;
  let skippedPass = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const t = line.trim();
    if (PASS_TEST_LINE_RE.test(t) && inErrorBlock === 0) {
      skippedPass++;
      continue;
    }
    if (ERROR_LINE_RE.test(line)) {
      inErrorBlock = 10;
      kept.push(line);
      continue;
    }
    if (inErrorBlock > 0) {
      kept.push(line);
      inErrorBlock--;
      continue;
    }
    if (summaryRe.test(t)) kept.push(line);
  }
  const source = kept.length > 0 ? kept : lines.slice(-maxLines);
  const deduped = dedupeRepeatedLines(source);
  const note = skippedPass ? [`[${skippedPass} passing lines omitted]`] : [];
  if (deduped.length <= maxLines) return [...note, ...deduped];
  return [...note, ...deduped.slice(0, Math.floor(maxLines * 0.6)), '... [middle omitted] ...', ...deduped.slice(-Math.floor(maxLines * 0.35))];
}

function condenseGeneric(lines, exitCode, maxLines) {
  const nonEmpty = dedupeRepeatedLines(lines).filter((l, i, arr) => !(l === '' && arr[i - 1] === ''));
  if (nonEmpty.length <= maxLines) return nonEmpty;

  if (exitCode !== 0) {
    const errLines = [];
    for (let i = 0; i < nonEmpty.length; i++) {
      if (ERROR_LINE_RE.test(nonEmpty[i])) {
        const start = Math.max(0, i - 2);
        const end = Math.min(nonEmpty.length, i + 5);
        for (let j = start; j < end; j++) errLines.push(nonEmpty[j]);
      }
    }
    const uniqueErr = [...new Set(errLines)];
    if (uniqueErr.length > 0 && uniqueErr.length <= maxLines) {
      return [...uniqueErr, '--- tail ---', ...nonEmpty.slice(-Math.min(25, Math.floor(maxLines / 3)))];
    }
  }

  const headCount = Math.floor(maxLines * 0.35);
  const tailCount = Math.max(10, maxLines - headCount - 1);
  return [
    ...nonEmpty.slice(0, headCount),
    `... [${nonEmpty.length - headCount - tailCount} lines condensed] ...`,
    ...nonEmpty.slice(-tailCount),
  ];
}

function condenseOutput(raw, opts = {}) {
  const exitCode = Number(opts.exitCode ?? 0);
  const maxLines = Math.max(10, Math.min(Number(opts.maxLines) || 80, 300));
  const cleanedLines = stripAnsiAndSpinners(raw);
  const rawLineCount = cleanedLines.length;
  const mode = opts.mode && opts.mode !== 'auto' ? opts.mode : detectMode(opts.command, cleanedLines);

  let condensed;
  if (mode === 'diff') condensed = condenseDiff(cleanedLines, maxLines);
  else if (mode === 'test') condensed = condenseTest(cleanedLines, exitCode, maxLines);
  else condensed = condenseGeneric(cleanedLines, exitCode, maxLines);

  const text = condensed.join('\n').trim();
  const outLineCount = text ? text.split('\n').length : 0;
  const rawChars = String(raw || '').length;
  const outChars = text.length;
  const savedChars = Math.max(0, rawChars - outChars);
  const footer =
    rawLineCount > outLineCount + 3
      ? `\n[condensed: ${rawLineCount} -> ${outLineCount} lines (~${Math.round(savedChars / 4)} tok saved), exit=${exitCode}]`
      : `\n[exit=${exitCode}]`;

  return {
    mode,
    exitCode,
    rawLines: rawLineCount,
    outputLines: outLineCount,
    savedChars,
    text: (text || '(no output)') + footer,
  };
}

module.exports = {
  condenseOutput,
  detectMode,
  stripAnsiAndSpinners,
};
