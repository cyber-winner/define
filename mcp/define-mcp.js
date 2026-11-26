#!/usr/bin/env node
'use strict';

const { spawn } = require('child_process');
const path = require('path');
const {
  getOutline,
  readSlice,
  searchCode,
} = require('../lib/symbols');
const { getPersistentMap } = require('../lib/repomap');
const { condenseOutput } = require('../lib/condense');

const SERVER_INFO = { name: 'define', version: '1.2.0' };
const PROTOCOL_VERSION = '2024-11-05';

const TOOLS = [
  {
    name: 'define_map',
    description: 'Compact repo symbol map; auto-uses .define/map.json when cached, or saves .define/map.md when save=true.',
    inputSchema: {
      type: 'object',
      properties: {
        root: { type: 'string', description: 'Directory path (defaults to cwd)' },
        query: { type: 'string', description: 'Optional keywords to prioritize matching paths' },
        budget: { type: 'number', description: 'Max characters (default 2200)' },
        save: { type: 'boolean', description: 'Persist full map to .define/map.md & .define/map.json' },
        refresh: { type: 'boolean', description: 'Force full rescan of the persistent map' },
      },
    },
  },
  {
    name: 'define_outline',
    description: 'Extract file symbol skeleton with exact start-end line ranges (~90% fewer tokens than reading).',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'File path' },
        root: { type: 'string', description: 'Optional base directory' },
        max_symbols: { type: 'number', description: 'Max symbols (default 80)' },
      },
      required: ['path'],
    },
  },
  {
    name: 'define_slice',
    description: 'Read only a named symbol body or bounded line range from a file.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'File path' },
        symbol: { type: 'string', description: 'Symbol name to extract (auto-locates range)' },
        start_line: { type: 'number', description: '1-based start line' },
        end_line: { type: 'number', description: '1-based end line' },
        context: { type: 'number', description: 'Extra lines around symbol (default 0)' },
        root: { type: 'string', description: 'Optional base directory' },
      },
      required: ['path'],
    },
  },
  {
    name: 'define_search',
    description: 'Fast grouped regex/text search capped by max_matches and trimmed snippets.',
    inputSchema: {
      type: 'object',
      properties: {
        pattern: { type: 'string', description: 'Regex or literal pattern' },
        path: { type: 'string', description: 'Optional file or subdir' },
        glob: { type: 'string', description: 'Optional glob filter (e.g. *.ts)' },
        max_matches: { type: 'number', description: 'Max matches (default 40)' },
        root: { type: 'string', description: 'Optional base directory' },
      },
      required: ['pattern'],
    },
  },
  {
    name: 'define_run',
    description: 'Run a shell command and condense noisy logs/tests/diffs while preserving errors and exit code.',
    inputSchema: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Shell command to execute' },
        cwd: { type: 'string', description: 'Working directory (defaults to cwd)' },
        mode: { type: 'string', enum: ['auto', 'test', 'diff', 'generic'], description: 'Condenser mode' },
        max_lines: { type: 'number', description: 'Max condensed lines (default 80)' },
        timeout_ms: { type: 'number', description: 'Timeout ms (default 60000)' },
      },
      required: ['command'],
    },
  },
];

function execShell(command, cwd, timeoutMs) {
  return new Promise((resolve) => {
    const child = spawn(command, [], {
      shell: true,
      cwd: cwd || process.cwd(),
      stdio: ['ignore', 'pipe', 'pipe'],
      env: process.env,
    });

    const chunks = [];
    let bytes = 0;
    const maxBytes = 4 * 1024 * 1024;
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, Math.max(1000, Math.min(timeoutMs || 60000, 180000)));

    function push(chunk) {
      if (bytes >= maxBytes) return;
      const slice = chunk.slice(0, maxBytes - bytes);
      chunks.push(slice);
      bytes += slice.length;
    }

    child.stdout.on('data', push);
    child.stderr.on('data', push);
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ code: 1, output: err.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      const raw = Buffer.concat(chunks).toString('utf8');
      const output = timedOut ? `${raw}\n[command timed out]` : raw;
      resolve({ code: timedOut ? 124 : code ?? 0, output });
    });
  });
}

async function callTool(name, args = {}) {
  const root = args.root ? path.resolve(args.root) : process.cwd();
  switch (name) {
    case 'define_map': {
      return getPersistentMap(root, {
        query: args.query,
        budget: args.budget,
        save: Boolean(args.save),
        refresh: Boolean(args.refresh),
      });
    }
    case 'define_outline': {
      if (!args.path) throw new Error('path is required');
      return getOutline(args.path, { root, maxSymbols: args.max_symbols }).formatted;
    }
    case 'define_slice': {
      if (!args.path) throw new Error('path is required');
      return readSlice(args.path, {
        root,
        symbol: args.symbol,
        startLine: args.start_line,
        endLine: args.end_line,
        context: args.context,
      }).formatted;
    }
    case 'define_search': {
      return searchCode(args.pattern, {
        root,
        path: args.path,
        glob: args.glob,
        maxMatches: args.max_matches,
      });
    }
    case 'define_run': {
      if (!args.command || typeof args.command !== 'string') {
        throw new Error('command is required');
      }
      const res = await execShell(args.command, args.cwd || root, args.timeout_ms);
      const condensed = condenseOutput(res.output, {
        command: args.command,
        exitCode: res.code,
        mode: args.mode || 'auto',
        maxLines: args.max_lines,
      });
      return condensed.text;
    }
    default: {
      const err = new Error(`Unknown tool: ${name}`);
      err.code = -32601;
      throw err;
    }
  }
}

let useContentLength = false;

function sendMessage(msg) {
  const body = JSON.stringify(msg);
  if (useContentLength) {
    const byteLen = Buffer.byteLength(body, 'utf8');
    process.stdout.write(`Content-Length: ${byteLen}\r\n\r\n${body}`);
  } else {
    process.stdout.write(`${body}\n`);
  }
}

async function handleRequest(msg) {
  if (!msg || typeof msg !== 'object') return;
  const hasId = Object.prototype.hasOwnProperty.call(msg, 'id') && msg.id !== null;
  const { id, method, params } = msg;

  // Notifications have no id and expect no response
  if (!hasId) return;

  try {
    if (method === 'initialize') {
      sendMessage({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: (params && params.protocolVersion) || PROTOCOL_VERSION,
          capabilities: { tools: {} },
          serverInfo: SERVER_INFO,
        },
      });
      return;
    }

    if (method === 'ping') {
      sendMessage({ jsonrpc: '2.0', id, result: {} });
      return;
    }

    if (method === 'tools/list') {
      sendMessage({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
      return;
    }

    if (method === 'resources/list') {
      sendMessage({ jsonrpc: '2.0', id, result: { resources: [] } });
      return;
    }

    if (method === 'prompts/list') {
      sendMessage({ jsonrpc: '2.0', id, result: { prompts: [] } });
      return;
    }

    if (method === 'tools/call') {
      const toolName = params && params.name;
      const toolArgs = (params && params.arguments) || {};
      try {
        const text = await callTool(toolName, toolArgs);
        sendMessage({
          jsonrpc: '2.0',
          id,
          result: { content: [{ type: 'text', text: String(text) }] },
        });
      } catch (err) {
        sendMessage({
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: `Error: ${err.message}` }],
            isError: true,
          },
        });
      }
      return;
    }

    sendMessage({
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    });
  } catch (err) {
    sendMessage({
      jsonrpc: '2.0',
      id,
      error: { code: err.code || -32603, message: err.message || 'Internal error' },
    });
  }
}

let buffer = Buffer.alloc(0);

function pumpMessages() {
  while (buffer.length > 0) {
    const headStr = buffer.toString('utf8', 0, Math.min(buffer.length, 64));
    if (/^Content-Length:\s*\d+/i.test(headStr)) {
      useContentLength = true;
      const sepIdx = buffer.indexOf('\r\n\r\n');
      const sepAlt = sepIdx === -1 ? buffer.indexOf('\n\n') : sepIdx;
      const sepLen = sepIdx !== -1 ? 4 : 2;
      if (sepAlt === -1) return;
      const header = buffer.slice(0, sepAlt).toString('utf8');
      const match = header.match(/Content-Length:\s*(\d+)/i);
      if (!match) {
        buffer = buffer.slice(sepAlt + sepLen);
        continue;
      }
      const len = Number(match[1]);
      const start = sepAlt + sepLen;
      if (buffer.length < start + len) return;
      const raw = buffer.slice(start, start + len).toString('utf8');
      buffer = buffer.slice(start + len);
      try {
        handleRequest(JSON.parse(raw));
      } catch {
        sendMessage({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
      }
      continue;
    }

    const nlIdx = buffer.indexOf('\n');
    if (nlIdx === -1) return;
    const line = buffer.slice(0, nlIdx).toString('utf8').trim();
    buffer = buffer.slice(nlIdx + 1);
    if (!line) continue;
    try {
      handleRequest(JSON.parse(line));
    } catch {
      sendMessage({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
    }
  }
}

function start() {
  process.stdin.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    pumpMessages();
  });
  process.stdin.on('end', () => {
    setImmediate(() => {});
  });
}

if (require.main === module) {
  start();
}

module.exports = { TOOLS, callTool, start };
