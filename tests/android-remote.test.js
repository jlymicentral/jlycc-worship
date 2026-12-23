'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const vm = require('node:vm');
const { WebSocket } = require('ws');
const { createPresentationState } = require('../src/main/state');
const {
  createWsControlServer,
  selectWsBindAddress,
  isTailscaleIp,
  TAILSCALE_WARNING,
} = require('../src/main/ws-server');

function httpGet(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    }).on('error', reject);
  });
}

function sendAndWait(ws, payload) {
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      ws.off('message', onMessage);
      reject(err);
    };
    const onMessage = (raw) => {
      const msg = JSON.parse(raw.toString('utf8'));
      if (msg.type === 'state') return;
      ws.off('message', onMessage);
      ws.off('error', onError);
      resolve(msg);
    };
    ws.on('message', onMessage);
    ws.once('error', onError);
    ws.send(JSON.stringify(payload));
  });
}

function loadInstructionsFn() {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'app.js'), 'utf8');
  const start = src.indexOf('  function buildRemoteInstructionsHtml(');
  const end = src.indexOf('\n  function openWsModal()', start);
  assert.ok(start !== -1 && end !== -1, 'buildRemoteInstructionsHtml must exist in src/renderer/app.js');
  const snippet = src.slice(start, end);
  const escapeHtml = (str) => String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
  const ctx = { escapeHtml };
  vm.createContext(ctx);
  vm.runInContext(`${snippet}\nthis.fn = buildRemoteInstructionsHtml;`, ctx);
  return ctx.fn;
}

test('isTailscaleIp matches only 100.64.0.0/10 IPv4 addresses', () => {
  assert.equal(isTailscaleIp('100.64.0.1'), true);
  assert.equal(isTailscaleIp('100.100.100.100'), true);
  assert.equal(isTailscaleIp('100.127.255.254'), true);
  assert.equal(isTailscaleIp('100.63.255.254'), false);
  assert.equal(isTailscaleIp('100.128.0.1'), false);
  assert.equal(isTailscaleIp('192.168.1.10'), false);
  assert.equal(isTailscaleIp('127.0.0.1'), false);
  assert.equal(isTailscaleIp('not-an-ip'), false);
});

test('selectWsBindAddress prefers Tailscale, else loopback with warning, else LAN when opted in', () => {
  const withTailscale = {
    eth0: [{ family: 'IPv4', internal: false, address: '192.168.1.50' }],
    tailscale0: [{ family: 'IPv4', internal: false, address: '100.85.12.34' }],
  };
  const tsRes = selectWsBindAddress({ interfaces: withTailscale, allowLan: false });
  assert.equal(tsRes.host, '100.85.12.34');
  assert.equal(tsRes.tailscaleIp, '100.85.12.34');
  assert.equal(tsRes.mode, 'tailscale');
  assert.equal(tsRes.warning, '');

  const noTailscale = {
    lo: [{ family: 'IPv4', internal: true, address: '127.0.0.1' }],
    wlan0: [{ family: 'IPv4', internal: false, address: '192.168.1.50' }],
  };
  const loopRes = selectWsBindAddress({ interfaces: noTailscale, allowLan: false });
  assert.equal(loopRes.host, '127.0.0.1');
  assert.equal(loopRes.tailscaleIp, '');
  assert.equal(loopRes.mode, 'loopback');
  assert.equal(loopRes.warning, TAILSCALE_WARNING);

  const lanRes = selectWsBindAddress({ interfaces: noTailscale, allowLan: true });
  assert.equal(lanRes.host, '0.0.0.0');
  assert.equal(lanRes.mode, 'lan');
  assert.match(lanRes.warning, /LAN mode/i);
});

test('WS server serves phone web remote page with required controls and no external CDNs', async () => {
  const presState = createPresentationState();
  const server = createWsControlServer({
    host: '127.0.0.1',
    port: 0,
    getPairingCode: () => '246810',
    presentationState: presState,
  });
  const { port } = await server.start();
  try {
    const res = await httpGet(`http://127.0.0.1:${port}/`);
    assert.equal(res.status, 200);
    assert.match(res.headers['content-type'] || '', /text\/html/i);
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    assert.equal(res.headers['cache-control'], 'no-store');

    for (const label of ['Prev', 'Next', 'Go Live', 'Logo', 'Black', 'Clear', 'Item Prev', 'Item Next', 'localStorage', 'Slide ']) {
      assert.ok(res.body.includes(label), `phone page missing "${label}"`);
    }
    assert.doesNotMatch(res.body, /https?:\/\/|fonts\.googleapis|cdn\./i, 'phone page must not load external CDN/fonts');

    const health = await httpGet(`http://127.0.0.1:${port}/health`);
    assert.equal(health.status, 200);
    assert.equal(JSON.parse(health.body).ok, true);

    const missing = await httpGet(`http://127.0.0.1:${port}/nope`);
    assert.equal(missing.status, 404);
  } finally {
    await server.stop();
  }
});

test('WS round trip supports pair, next, goLive (with itemIndex), wrong code rejection, and same-origin', async () => {
  const presState = createPresentationState();
  presState.addScheduleItem({
    id: 'i1',
    type: 'song',
    title: 'Song One',
    slides: [
      { label: 'V1', text: 'First line' },
      { label: 'V2', text: 'Second line' },
    ],
  });
  presState.addScheduleItem({
    id: 'i2',
    type: 'song',
    title: 'Song Two',
    slides: [{ label: 'V1', text: 'Second song line' }],
  });

  const server = createWsControlServer({
    host: '127.0.0.1',
    port: 0,
    getPairingCode: () => '135790',
    presentationState: presState,
  });
  const { port } = await server.start();
  try {
    // Same-origin phone browser request allowed
    const ws = await new Promise((resolve, reject) => {
      const sock = new WebSocket(`ws://127.0.0.1:${port}`, {
        headers: { Origin: `http://127.0.0.1:${port}` },
      });
      sock.once('open', () => resolve(sock));
      sock.once('error', reject);
    });

    try {
      const bad = await sendAndWait(ws, { cmd: 'auth', code: '999999' });
      assert.equal(bad.ok, false);
      assert.match(bad.error, /pairing code/i);

      const authOk = await sendAndWait(ws, { cmd: 'auth', code: '135790' });
      assert.equal(authOk.ok, true);

      const liveRes = await sendAndWait(ws, { cmd: 'goLive' });
      assert.equal(liveRes.ok, true);
      assert.equal(liveRes.state.liveItemIndex, 0);
      assert.equal(liveRes.state.liveSlideIndex, 0);

      const nextRes = await sendAndWait(ws, { cmd: 'next' });
      assert.equal(nextRes.ok, true);
      assert.equal(nextRes.state.liveSlideIndex, 1);

      const selectRes = await sendAndWait(ws, { cmd: 'goLive', itemIndex: 1, slideIndex: 0 });
      assert.equal(selectRes.ok, true);
      assert.equal(selectRes.state.liveItemIndex, 1);
      assert.equal(selectRes.state.liveSlide.text, 'Second song line');
    } finally {
      ws.close();
    }
  } finally {
    await server.stop();
  }
});

test('in-app instructions panel renders live Tailscale IP, port, code, URL, and missing-Tailscale warning', () => {
  const buildHtml = loadInstructionsFn();

  const withTs = buildHtml(
    {
      running: true,
      tailscaleIp: '100.85.12.34',
      displayIp: '100.85.12.34',
      port: 8780,
      url: 'http://100.85.12.34:8780/',
      code: '654321',
      connectedCount: 2,
      warning: '',
    },
    { wsPort: 8780, pairingCode: '654321' }
  );
  assert.ok(withTs.includes('How to connect your phone'));
  assert.ok(withTs.includes('Remote ON'));
  assert.ok(withTs.includes('100.85.12.34'));
  assert.ok(withTs.includes('8780'));
  assert.ok(withTs.includes('654321'));
  assert.ok(withTs.includes('http://100.85.12.34:8780/'));
  assert.ok(withTs.includes('Connected phones: <strong>2</strong>'));
  assert.ok(withTs.includes('m-ws-copy-code'));
  assert.ok(withTs.includes('m-ws-copy-url'));

  const noTs = buildHtml(
    {
      running: false,
      tailscaleIp: '',
      displayIp: '127.0.0.1',
      port: 8780,
      url: 'http://127.0.0.1:8780/',
      code: '112233',
      connectedCount: 0,
      warning: TAILSCALE_WARNING,
    },
    { wsPort: 8780, pairingCode: '112233' }
  );
  assert.ok(noTs.includes('Remote OFF'));
  assert.ok(noTs.includes('Tailscale not detected - install it'));
  assert.ok(noTs.includes(TAILSCALE_WARNING));
});

test('Android workflow and network_security_config exist with expected settings', () => {
  const wf = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'build-android.yml'), 'utf8');
  assert.ok(wf.includes('remote-v*'));
  assert.ok(wf.includes('workflow_dispatch'));
  assert.ok(wf.includes('ubuntu-latest'));
  assert.ok(wf.includes("java-version: '17'"));
  assert.ok(wf.includes('assembleDebug'));
  assert.ok(wf.includes('my-worship-remote-'));
  assert.ok(wf.includes('--draft'));

  const nsc = fs.readFileSync(
    path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'res', 'xml', 'network_security_config.xml'),
    'utf8'
  );
  assert.ok(nsc.includes('cleartextTrafficPermitted="true"'));
  assert.match(nsc, /Tailscale/i);
});
