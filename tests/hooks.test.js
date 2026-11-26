'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const HOOKS_DIR = path.resolve(__dirname, '..', 'hooks');

function runHook(scriptName, payload, extraEnv = {}) {
  const out = execFileSync(process.execPath, [path.join(HOOKS_DIR, scriptName)], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...process.env, ...extraEnv },
  });
  return JSON.parse(out);
}

test('SessionStart emits valid host-specific JSON for all 5 platforms', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'define-hook-'));
  try {
    const stateDir = path.join(tmp, 'state');
    fs.writeFileSync(path.join(tmp, 'index.js'), 'export function hi() { return 1; }\n');

    const claude = runHook('define-session.js', { cwd: tmp }, { DEFINE_STATE_DIR: stateDir, CLAUDE_PLUGIN_ROOT: '/p' });
    assert.match(claude.hookSpecificOutput.additionalContext, /DEFINE ACTIVE \(balanced\)/);

    const codex = runHook('define-session.js', { cwd: tmp }, { DEFINE_STATE_DIR: stateDir, PLUGIN_DATA: stateDir, CLAUDE_PLUGIN_ROOT: '/p' });
    assert.equal(codex.hookSpecificOutput.hookEventName, 'SessionStart');

    const agy = runHook('define-session.js', { conversationId: 'c1', workspacePaths: [tmp] }, { DEFINE_STATE_DIR: stateDir });
    assert.match(agy.injectSteps[0].systemMessage.systemMessage, /DEFINE ACTIVE/);

    const gemini = runHook('define-session.js', { cwd: tmp, hook_event_name: 'SessionStart' }, { DEFINE_STATE_DIR: stateDir, GEMINI_CLI: '1' });
    assert.match(gemini.hookSpecificOutput.additionalContext, /DEFINE ACTIVE/);

    const copilot = runHook('define-session.js', { cwd: tmp }, { DEFINE_STATE_DIR: stateDir, COPILOT_PLUGIN_DATA: stateDir });
    assert.match(copilot.additionalContext, /DEFINE ACTIVE/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('PreToolUse blocks huge unbounded reads with symbol outline and respects Codex schema rules', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'define-pre-'));
  try {
    const stateDir = path.join(tmp, 'state');
    const bigFile = path.join(tmp, 'big.js');
    const lines = ['export function targetFn() {', '  return 1;', '}'];
    while (lines.length < 650) lines.push(`// padding line ${lines.length}`);
    fs.writeFileSync(bigFile, lines.join('\n'), 'utf8');

    // Unbounded read in balanced mode (>600 lines) -> deny with outline
    const claudeDeny = runHook(
      'define-pretool.js',
      { cwd: tmp, tool_name: 'Read', tool_input: { file_path: bigFile } },
      { DEFINE_STATE_DIR: stateDir, CLAUDE_PLUGIN_ROOT: '/p' }
    );
    assert.equal(claudeDeny.hookSpecificOutput.permissionDecision, 'deny');
    assert.match(claudeDeny.hookSpecificOutput.permissionDecisionReason, /L1-3 \[fn\] targetFn\(\)/);

    // Bounded read -> allow
    const claudeAllow = runHook(
      'define-pretool.js',
      { cwd: tmp, tool_name: 'Read', tool_input: { file_path: bigFile, offset: 1, limit: 20 } },
      { DEFINE_STATE_DIR: stateDir, CLAUDE_PLUGIN_ROOT: '/p' }
    );
    assert.deepEqual(claudeAllow, {});

    // Codex allow must NOT emit permissionDecision: "allow"
    const codexAllow = runHook(
      'define-pretool.js',
      { cwd: tmp, tool_name: 'read_file', tool_input: { path: bigFile, offset: 1, limit: 20 } },
      { DEFINE_STATE_DIR: stateDir, PLUGIN_DATA: stateDir, CLAUDE_PLUGIN_ROOT: '/p' }
    );
    assert.equal(codexAllow.hookSpecificOutput?.permissionDecision, undefined);

    // Antigravity unbounded read -> decision: "deny"
    const agyDeny = runHook(
      'define-pretool.js',
      { conversationId: 'c1', workspacePaths: [tmp], toolCall: { name: 'read_file', args: { Path: bigFile } } },
      { DEFINE_STATE_DIR: stateDir }
    );
    assert.equal(agyDeny.decision, 'deny');
    assert.match(agyDeny.reason, /targetFn/);

    // Gemini CLI BeforeTool unbounded read -> decision: "deny"
    const gemDeny = runHook(
      'define-pretool.js',
      { cwd: tmp, hook_event_name: 'BeforeTool', tool_name: 'read_file', tool_input: { file_path: bigFile } },
      { DEFINE_STATE_DIR: stateDir, GEMINI_CLI: '1' }
    );
    assert.equal(gemDeny.decision, 'deny');

    // Copilot CLI unbounded read -> permissionDecision: "deny"
    const copDeny = runHook(
      'define-pretool.js',
      { cwd: tmp, toolName: 'view', toolArgs: { path: bigFile } },
      { DEFINE_STATE_DIR: stateDir, COPILOT_PLUGIN_DATA: stateDir }
    );
    assert.equal(copDeny.permissionDecision, 'deny');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('UserPromptSubmit handles mode switching and stats cleanly', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'define-prm-'));
  try {
    const stateDir = path.join(tmp, 'state');
    const sw = runHook(
      'define-prompt.js',
      { cwd: tmp, prompt: '/define strict' },
      { DEFINE_STATE_DIR: stateDir, CLAUDE_PLUGIN_ROOT: '/p' }
    );
    assert.match(sw.hookSpecificOutput.additionalContext, /DEFINE MODE SET: strict/);

    const st = runHook(
      'define-prompt.js',
      { cwd: tmp, prompt: '/define stats' },
      { DEFINE_STATE_DIR: stateDir, CLAUDE_PLUGIN_ROOT: '/p' }
    );
    assert.match(st.hookSpecificOutput.additionalContext, /DEFINE STATS \(mode=strict\)/);

    const normal = runHook(
      'define-prompt.js',
      { cwd: tmp, prompt: 'fix the login bug' },
      { DEFINE_STATE_DIR: stateDir, CLAUDE_PLUGIN_ROOT: '/p' }
    );
    assert.deepEqual(normal, {});

    // /define-map creates .define/map.md + .define/map.json, and SessionStart reuses it
    fs.writeFileSync(path.join(tmp, 'app.js'), 'export function mainLoop() { return 42; }\n');
    const mapRes = runHook(
      'define-prompt.js',
      { cwd: tmp, prompt: '/define-map' },
      { DEFINE_STATE_DIR: stateDir, CLAUDE_PLUGIN_ROOT: '/p' }
    );
    assert.match(mapRes.hookSpecificOutput.additionalContext, /DEFINE REPO MAP SAVED/);
    assert.equal(fs.existsSync(path.join(tmp, '.define', 'map.md')), true);

    const sessionReused = runHook(
      'define-session.js',
      { cwd: tmp },
      { DEFINE_STATE_DIR: stateDir, CLAUDE_PLUGIN_ROOT: '/p' }
    );
    assert.match(sessionReused.hookSpecificOutput.additionalContext, /cached map:/);
    assert.match(sessionReused.hookSpecificOutput.additionalContext, /mainLoop:1/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('PostToolUse nudges on large output (cooldown respected) and SubagentStart emits concise directive', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'define-post-'));
  try {
    const stateDir = path.join(tmp, 'state');
    const bigText = 'x'.repeat(13000);

    // First 3 calls without nudge threshold reached? Wait: lastNudgeCall starts 0, toolCallsObserved increments to 1,
    // wait: s.toolCallsObserved - last >= 4! So calls 1..3 don't nudge, call 4 nudges, call 5 does not!
    for (let i = 1; i <= 3; i++) {
      const res = runHook(
        'define-posttool.js',
        { cwd: tmp, tool_name: 'Bash', tool_response: bigText },
        { DEFINE_STATE_DIR: stateDir, CLAUDE_PLUGIN_ROOT: '/p' }
      );
      assert.deepEqual(res, {});
    }
    const fourth = runHook(
      'define-posttool.js',
      { cwd: tmp, tool_name: 'Bash', tool_response: bigText },
      { DEFINE_STATE_DIR: stateDir, CLAUDE_PLUGIN_ROOT: '/p' }
    );
    assert.match(fourth.hookSpecificOutput.additionalContext, /DEFINE: last Bash output/);

    // Antigravity PostToolUse must return {} while still recording toolCallsObserved
    const agyPost = runHook(
      'define-posttool.js',
      { conversationId: 'c1', workspacePaths: [tmp], toolCall: { name: 'run_command' }, tool_output: bigText },
      { DEFINE_STATE_DIR: stateDir }
    );
    assert.deepEqual(agyPost, {});
    const cfg = require('../lib/config');
    const agyStats = cfg.readStats('antigravity', tmp, { DEFINE_STATE_DIR: stateDir });
    assert.equal(agyStats.toolCallsObserved, 5);

    const sub = runHook(
      'define-subagent.js',
      { cwd: tmp },
      { DEFINE_STATE_DIR: stateDir, CLAUDE_PLUGIN_ROOT: '/p' }
    );
    assert.match(sub.hookSpecificOutput.additionalContext, /DEFINE \(balanced\)/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('PreCompact preserves handoff across compaction, Stop records telemetry, and PreToolUse rewrites safe git/strict commands', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'define-v11-'));
  try {
    const stateDir = path.join(tmp, 'state');
    const transcript = path.join(tmp, 'transcript.jsonl');
    fs.writeFileSync(
      transcript,
      [
        JSON.stringify({
          message: {
            usage: { input_tokens: 100, cache_read_input_tokens: 400, output_tokens: 50 },
            content: [{ type: 'tool_use', name: 'mcp__define__define_slice', input: { path: 'a.js' } }],
          },
        }),
        JSON.stringify({
          message: {
            usage: { input_tokens: 80, cache_read_input_tokens: 320, output_tokens: 30 },
            content: [{ type: 'tool_use', name: 'Edit', input: { file_path: 'src/app.js' } }],
          },
        }),
      ].join('\n') + '\n',
      'utf8'
    );

    runHook(
      'define-compact.js',
      { cwd: tmp, transcript_path: transcript, trigger: 'auto' },
      { DEFINE_STATE_DIR: stateDir, CLAUDE_PLUGIN_ROOT: '/p' }
    );

    const resumed = runHook(
      'define-session.js',
      { cwd: tmp, source: 'compact' },
      { DEFINE_STATE_DIR: stateDir, CLAUDE_PLUGIN_ROOT: '/p' }
    );
    assert.match(resumed.hookSpecificOutput.additionalContext, /COMPACT HANDOFF/);
    assert.match(resumed.hookSpecificOutput.additionalContext, /src\/app\.js/);

    runHook(
      'define-stop.js',
      { cwd: tmp, transcript_path: transcript },
      { DEFINE_STATE_DIR: stateDir, CLAUDE_PLUGIN_ROOT: '/p' }
    );
    const stats = runHook(
      'define-prompt.js',
      { cwd: tmp, prompt: '/define stats' },
      { DEFINE_STATE_DIR: stateDir, CLAUDE_PLUGIN_ROOT: '/p' }
    );
    assert.match(stats.hookSpecificOutput.additionalContext, /apiTurns=2/);
    assert.match(stats.hookSpecificOutput.additionalContext, /cacheHit=80%/);
    assert.match(stats.hookSpecificOutput.additionalContext, /defineTools=1\/2/);

    // PreToolUse safe git log pagination rewrite on Claude & Antigravity, skipped on Codex
    const claudeGit = runHook(
      'define-pretool.js',
      { cwd: tmp, tool_name: 'Bash', tool_input: { command: 'git log' } },
      { DEFINE_STATE_DIR: stateDir, CLAUDE_PLUGIN_ROOT: '/p' }
    );
    assert.equal(claudeGit.hookSpecificOutput.updatedInput.command, 'git --no-pager log -n 20 --oneline');

    const agyGit = runHook(
      'define-pretool.js',
      { conversationId: 'c1', workspacePaths: [tmp], toolCall: { name: 'run_command', args: { CommandLine: 'git log' } } },
      { DEFINE_STATE_DIR: stateDir }
    );
    assert.equal(agyGit.overwrite.CommandLine, 'git --no-pager log -n 20 --oneline');

    const codexGit = runHook(
      'define-pretool.js',
      { cwd: tmp, tool_name: 'shell', tool_input: { command: 'git log' } },
      { DEFINE_STATE_DIR: stateDir, PLUGIN_DATA: stateDir, CLAUDE_PLUGIN_ROOT: '/p' }
    );
    assert.equal(codexGit.hookSpecificOutput?.updatedInput, undefined);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
