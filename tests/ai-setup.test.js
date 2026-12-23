'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const DOC_PATH = path.resolve(__dirname, '../docs/AI-SETUP.md');

function extractBlock(md, heading, lang) {
  const headingIdx = md.indexOf(heading);
  assert.notEqual(headingIdx, -1, `Missing heading: ${heading}`);
  const after = md.slice(headingIdx);
  const re = new RegExp('```' + lang + '\\r?\\n([\\s\\S]*?)\\r?\\n```');
  const match = after.match(re);
  assert.ok(match, `Missing ${lang} code block under ${heading}`);
  return match[1];
}

function stripJsoncComments(input) {
  let out = '';
  let inStr = false;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    const next = input[i + 1];
    if (ch === '"' && input[i - 1] !== '\\') {
      inStr = !inStr;
      out += ch;
      continue;
    }
    if (!inStr && ch === '/' && next === '/') {
      while (i < input.length && input[i] !== '\n') i += 1;
      out += '\n';
      continue;
    }
    if (!inStr && ch === '/' && next === '*') {
      i += 2;
      while (i < input.length && !(input[i] === '*' && input[i + 1] === '/')) i += 1;
      i += 1;
      continue;
    }
    out += ch;
  }
  return out.replace(/,(\s*[}\]])/g, '$1');
}

function findPythonWithTomllib() {
  for (const bin of ['python3.12', 'python3.11', 'python3.13', '/opt/homebrew/bin/python3.12', 'python3']) {
    try {
      execFileSync(bin, ['-c', 'import tomllib'], { stdio: 'ignore' });
      return bin;
    } catch {
      // try next
    }
  }
  return null;
}

test('docs/AI-SETUP.md includes all required agents and remote API guidance', () => {
  const md = fs.readFileSync(DOC_PATH, 'utf8');
  assert.match(md, /claude mcp add/);
  assert.match(md, /mcp_config\.json/);
  assert.match(md, /config\.toml/);
  assert.match(md, /opencode\.jsonc/);
  assert.match(md, /config\.yaml/);
  assert.match(md, /Allow LAN/);
  assert.match(md, /Tailscale/i);
  assert.match(md, /--token-env/);
  assert.match(md, /curl/);
});

test('agy / Gemini CLI JSON snippet parses cleanly', () => {
  const md = fs.readFileSync(DOC_PATH, 'utf8');
  const raw = extractBlock(md, '### agy / Gemini CLI', 'json');
  const parsed = JSON.parse(raw);
  assert.ok(parsed.mcpServers && typeof parsed.mcpServers === 'object');
  const server = Object.values(parsed.mcpServers)[0];
  assert.equal(server.command, 'node');
  assert.ok(server.args.includes('--api'));
  assert.ok(server.args.includes('--token-env'));
});

test('OpenCode JSONC snippet parses cleanly after comment strip', () => {
  const md = fs.readFileSync(DOC_PATH, 'utf8');
  const raw = extractBlock(md, '### OpenCode', 'jsonc');
  const parsed = JSON.parse(stripJsoncComments(raw));
  assert.ok(parsed.mcp && typeof parsed.mcp === 'object');
  const server = Object.values(parsed.mcp)[0];
  assert.equal(server.type, 'local');
  assert.ok(Array.isArray(server.command));
  assert.ok(server.command.includes('--api'));
  assert.ok(server.command.includes('--token-env'));
});

test('Codex CLI TOML snippet parses cleanly', () => {
  const md = fs.readFileSync(DOC_PATH, 'utf8');
  const raw = extractBlock(md, '### Codex CLI', 'toml');
  const py = findPythonWithTomllib();
  assert.ok(py, 'Expected python with tomllib (3.11+) to validate TOML snippet');
  const json = execFileSync(
    py,
    ['-c', 'import json, sys, tomllib; print(json.dumps(tomllib.loads(sys.stdin.read())))'],
    { input: raw, encoding: 'utf8' }
  );
  const parsed = JSON.parse(json);
  assert.ok(parsed.mcp_servers && typeof parsed.mcp_servers === 'object');
  const server = Object.values(parsed.mcp_servers)[0];
  assert.equal(server.command, 'node');
  assert.ok(server.args.includes('--api'));
  assert.ok(server.args.includes('--token-env'));
});

const hasRuby = spawnSync('ruby', ['--version'], { stdio: 'ignore' }).status === 0;

test('Hermes YAML snippet parses cleanly', { skip: hasRuby ? false : 'ruby not installed' }, () => {
  const md = fs.readFileSync(DOC_PATH, 'utf8');
  const raw = extractBlock(md, '### Hermes', 'yaml');
  const json = execFileSync(
    'ruby',
    ['-ryaml', '-rjson', '-e', 'puts JSON.generate(YAML.safe_load(STDIN.read))'],
    { input: raw, encoding: 'utf8' }
  );
  const parsed = JSON.parse(json);
  assert.ok(parsed.mcp_servers && typeof parsed.mcp_servers === 'object');
  const server = Object.values(parsed.mcp_servers)[0];
  assert.equal(server.command, 'node');
  assert.ok(server.args.includes('--api'));
  assert.ok(server.args.includes('--token-env'));
});
