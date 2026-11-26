'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const MCP_PATH = path.resolve(__dirname, '..', 'mcp', 'define-mcp.js');
const REPO_ROOT = path.resolve(__dirname, '..');

test('MCP stdio server handles initialize, tools/list, and all 5 define_* tools', async () => {
  const child = spawn(process.execPath, [MCP_PATH], { stdio: ['pipe', 'pipe', 'pipe'] });

  const responses = new Map();
  let buf = '';
  const waiters = [];

  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buf += chunk;
    let idx;
    while ((idx = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      if (msg.id !== undefined) {
        responses.set(msg.id, msg);
        for (const w of waiters) w();
      }
    }
  });

  function rpc(id, method, params = {}) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`RPC timeout for ${method}`)), 5000);
      const check = () => {
        if (responses.has(id)) {
          clearTimeout(timer);
          resolve(responses.get(id));
        }
      };
      waiters.push(check);
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  }

  try {
    const init = await rpc(1, 'initialize', { protocolVersion: '2024-11-05' });
    assert.equal(init.result.serverInfo.name, 'define');

    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');

    const list = await rpc(2, 'tools/list');
    const names = list.result.tools.map((t) => t.name);
    assert.deepEqual(names, ['define_map', 'define_outline', 'define_slice', 'define_search', 'define_run']);

    const outline = await rpc(3, 'tools/call', {
      name: 'define_outline',
      arguments: { path: 'lib/condense.js', root: REPO_ROOT },
    });
    assert.match(outline.result.content[0].text, /condenseOutput/);

    const slice = await rpc(4, 'tools/call', {
      name: 'define_slice',
      arguments: { path: 'lib/condense.js', symbol: 'detectMode', root: REPO_ROOT },
    });
    assert.match(slice.result.content[0].text, /function detectMode/);

    const runRes = await rpc(5, 'tools/call', {
      name: 'define_run',
      arguments: { command: 'echo ok_from_define_run', cwd: REPO_ROOT },
    });
    assert.match(runRes.result.content[0].text, /ok_from_define_run/);
    assert.match(runRes.result.content[0].text, /exit=0/);

    const nodeRun = await rpc(6, 'tools/call', {
      name: 'define_run',
      arguments: { command: "node -e \"console.log('quoted_ok')\"", cwd: REPO_ROOT },
    });
    assert.match(nodeRun.result.content[0].text, /quoted_ok/);

    const mapRes = await rpc(7, 'tools/call', {
      name: 'define_map',
      arguments: { root: REPO_ROOT, query: 'condense' },
    });
    assert.match(mapRes.result.content[0].text, /condense\.js/);

    const searchRes = await rpc(8, 'tools/call', {
      name: 'define_search',
      arguments: { pattern: 'condenseOutput', root: REPO_ROOT },
    });
    assert.match(searchRes.result.content[0].text, /lib\/condense\.js/);

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'define-mcp-map-'));
    try {
      fs.writeFileSync(path.join(tmp, 'srv.js'), 'export function serve() {}\n');
      const saveMap = await rpc(9, 'tools/call', {
        name: 'define_map',
        arguments: { root: tmp, save: true },
      });
      assert.match(saveMap.result.content[0].text, /saved \.define\/map\.md/);
      assert.equal(fs.existsSync(path.join(tmp, '.define', 'map.md')), true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  } finally {
    child.stdin.end();
    child.kill();
  }
});
