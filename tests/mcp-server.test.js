'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const readline = require('node:readline');

const { createStore } = require('../src/db/store');
const { createPresentationState } = require('../src/main/state');
const { createCommands } = require('../src/main/commands');
const { createApiServer } = require('../src/main/api-server');

test('mcp server lists tools and round-trips a tool call against ephemeral REST API', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jlyw-mcp-test-'));
  const store = createStore(path.join(dir, 'mcp.db'));
  const presState = createPresentationState();
  const commands = createCommands({ store, presState });
  const server = createApiServer({ host: '127.0.0.1', port: 0, store, commands });
  const { port } = await server.start();
  const rawToken = store.createToken({ name: 'mcp', scope: 'write' }).token;

  const mcpPath = path.join(__dirname, '..', 'src', 'mcp', 'server.js');
  const child = spawn(process.execPath, [mcpPath, '--api', `http://127.0.0.1:${port}`, '--token-env', 'JLYW_TEST_TOKEN'], {
    env: { ...process.env, JLYW_TEST_TOKEN: rawToken },
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  const rl = readline.createInterface({ input: child.stdout });
  const pending = new Map();
  rl.on('line', (line) => {
    const msg = JSON.parse(line);
    const resolve = pending.get(msg.id);
    if (resolve) {
      pending.delete(msg.id);
      resolve(msg);
    }
  });

  const rpc = (id, method, params) =>
    new Promise((resolve) => {
      pending.set(id, resolve);
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });

  try {
    const init = await rpc(1, 'initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'test', version: '0' } });
    assert.equal(init.result.serverInfo.name, 'jly-worship-mcp');

    const list = await rpc(2, 'tools/list', {});
    const names = list.result.tools.map((t) => t.name);
    assert.ok(names.includes('list_songs'));
    assert.ok(names.includes('add_song'));
    assert.ok(names.includes('lookup_scripture'));
    assert.ok(names.includes('bootstrap'));
    assert.ok(names.includes('get_midi_map'));
    assert.ok(names.includes('set_midi_map'));

    const callAdd = await rpc(3, 'tools/call', {
      name: 'add_song',
      arguments: { title: 'MCP Song', author: 'AI', lyrics: 'Verse 1\nMCP works' },
    });
    assert.equal(callAdd.result.isError, false);
    const addedData = JSON.parse(callAdd.result.content[0].text);
    assert.equal(addedData.ok, true);
    assert.equal(addedData.song.title, 'MCP Song');

    const callList = await rpc(4, 'tools/call', {
      name: 'list_songs',
      arguments: { q: 'MCP Song' },
    });
    const listData = JSON.parse(callList.result.content[0].text);
    assert.equal(listData.songs.length, 1);
  } finally {
    child.kill();
    rl.close();
    await server.stop();
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
