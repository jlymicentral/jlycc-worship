'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');
const { WebSocket } = require('ws');
const { createPresentationState } = require('../src/main/state');
const RemoteLink = require('../src/core/remote-link');
const QrCode = require('../src/renderer/qr');
const {
  createWsControlServer,
  selectWsBindAddress,
  isTailscaleIp,
  isPrivateIpv4,
  TAILSCALE_WARNING,
  OFFLINE_WARNING,
  NO_PRIVATE_IP_WARNING,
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
  const start = src.indexOf('  function buildPairingQrBlock(');
  const end = src.indexOf('\n  function openWsModal()', start);
  assert.ok(start !== -1 && end !== -1, 'buildPairingQrBlock/buildRemoteInstructionsHtml must exist in src/renderer/app.js');
  const snippet = src.slice(start, end);
  const escapeHtml = (str) => String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
  const ctx = {
    escapeHtml,
    window: { RemoteLink, QrCode },
  };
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

test('isPrivateIpv4 matches only RFC1918 private IPv4 addresses', () => {
  assert.equal(isPrivateIpv4('10.0.0.1'), true);
  assert.equal(isPrivateIpv4('10.255.255.254'), true);
  assert.equal(isPrivateIpv4('172.16.0.1'), true);
  assert.equal(isPrivateIpv4('172.31.255.254'), true);
  assert.equal(isPrivateIpv4('192.168.0.1'), true);
  assert.equal(isPrivateIpv4('192.168.43.10'), true);

  assert.equal(isPrivateIpv4('172.15.255.254'), false);
  assert.equal(isPrivateIpv4('172.32.0.1'), false);
  assert.equal(isPrivateIpv4('192.167.1.1'), false);
  assert.equal(isPrivateIpv4('100.64.0.1'), false);
  assert.equal(isPrivateIpv4('127.0.0.1'), false);
  assert.equal(isPrivateIpv4('0.0.0.0'), false);
  assert.equal(isPrivateIpv4('8.8.8.8'), false);
  assert.equal(isPrivateIpv4('not-an-ip'), false);
});

test('selectWsBindAddress matrix: tailscale, hotspot, both, none, multi-interface, public rejected, toggle off, never 0.0.0.0', () => {
  // Tailscale only
  const tsOnly = selectWsBindAddress({
    interfaces: { tailscale0: [{ family: 'IPv4', internal: false, address: '100.85.12.34' }] },
    allowLan: false,
  });
  assert.equal(tsOnly.host, '100.85.12.34');
  assert.equal(tsOnly.mode, 'tailscale');
  assert.equal(tsOnly.warning, '');

  // Both Tailscale and hotspot -> Tailscale wins even with toggle ON
  const both = selectWsBindAddress({
    interfaces: {
      wlan0: [{ family: 'IPv4', internal: false, address: '192.168.43.10' }],
      tailscale0: [{ family: 'IPv4', internal: false, address: '100.85.12.34' }],
    },
    allowLan: true,
    preferredInterface: 'wlan0',
  });
  assert.equal(both.host, '100.85.12.34');
  assert.equal(both.mode, 'tailscale');
  assert.notEqual(both.host, '0.0.0.0');

  // Hotspot only, toggle OFF -> loopback + warning
  const hotspotOff = selectWsBindAddress({
    interfaces: {
      lo: [{ family: 'IPv4', internal: true, address: '127.0.0.1' }],
      wlan0: [{ family: 'IPv4', internal: false, address: '192.168.43.10' }],
    },
    allowLan: false,
  });
  assert.equal(hotspotOff.host, '127.0.0.1');
  assert.equal(hotspotOff.mode, 'loopback');
  assert.equal(hotspotOff.warning, TAILSCALE_WARNING);

  // Hotspot only, toggle ON -> binds to that ONE private IP, never 0.0.0.0
  const hotspotOn = selectWsBindAddress({
    interfaces: {
      lo: [{ family: 'IPv4', internal: true, address: '127.0.0.1' }],
      wlan0: [{ family: 'IPv4', internal: false, address: '192.168.43.10' }],
    },
    allowLan: true,
  });
  assert.equal(hotspotOn.host, '192.168.43.10');
  assert.equal(hotspotOn.selectedInterface, 'wlan0');
  assert.equal(hotspotOn.mode, 'offline');
  assert.equal(hotspotOn.warning, OFFLINE_WARNING);
  assert.notEqual(hotspotOn.host, '0.0.0.0');

  // Multiple private interfaces -> defaults to first, respects preferredInterface
  const multi = {
    wlan0: [{ family: 'IPv4', internal: false, address: '192.168.43.10' }],
    bnep0: [{ family: 'IPv4', internal: false, address: '172.20.10.5' }],
  };
  const multiDefault = selectWsBindAddress({ interfaces: multi, allowLan: true });
  assert.equal(multiDefault.host, '192.168.43.10');
  assert.equal(multiDefault.privateInterfaces.length, 2);

  const multiPicked = selectWsBindAddress({ interfaces: multi, allowLan: true, preferredInterface: 'bnep0' });
  assert.equal(multiPicked.host, '172.20.10.5');
  assert.equal(multiPicked.selectedInterface, 'bnep0');
  assert.equal(multiPicked.mode, 'offline');

  // Public IP & 0.0.0.0 rejected even when toggle ON
  const publicOnly = selectWsBindAddress({
    interfaces: {
      eth0: [
        { family: 'IPv4', internal: false, address: '8.8.8.8' },
        { family: 'IPv4', internal: false, address: '0.0.0.0' },
      ],
    },
    allowLan: true,
  });
  assert.equal(publicOnly.host, '127.0.0.1');
  assert.equal(publicOnly.mode, 'loopback');
  assert.equal(publicOnly.warning, NO_PRIVATE_IP_WARNING);
  assert.equal(publicOnly.privateInterfaces.length, 0);

  // None
  const none = selectWsBindAddress({ interfaces: {}, allowLan: true });
  assert.equal(none.host, '127.0.0.1');
  assert.equal(none.mode, 'loopback');
  assert.equal(none.warning, NO_PRIVATE_IP_WARNING);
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
    assert.doesNotMatch(res.body, /https?:\/\/[a-z0-9.-]+|fonts\.googleapis|cdn\./i, 'phone page must not load external CDN/fonts');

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

test('RemoteLink buildPairingLink and parsePairingLink handle encoding, hash-only, and invalid input', () => {
  const link = RemoteLink.buildPairingLink({ ip: '100.85.12.34', port: 8780, code: '654321' });
  assert.equal(link, 'http://100.85.12.34:8780/#code=654321');
  assert.deepEqual(RemoteLink.parsePairingLink(link), {
    ip: '100.85.12.34',
    port: '8780',
    code: '654321',
  });

  const encoded = RemoteLink.buildPairingLink({ ip: '100.64.0.9', port: 9001, code: 'a b&c=1' });
  assert.equal(encoded, 'http://100.64.0.9:9001/#code=a%20b%26c%3D1');
  assert.deepEqual(RemoteLink.parsePairingLink(encoded), {
    ip: '100.64.0.9',
    port: '9001',
    code: 'a b&c=1',
  });

  assert.deepEqual(RemoteLink.parsePairingLink('#code=123456'), {
    ip: '',
    port: '',
    code: '123456',
  });
  assert.deepEqual(RemoteLink.parsePairingLink('http://100.70.1.2/#code=998877'), {
    ip: '100.70.1.2',
    port: '8780',
    code: '998877',
  });
  assert.equal(RemoteLink.buildPairingLink({ ip: '', port: 8780, code: '123456' }), '');
  assert.equal(RemoteLink.parsePairingLink(''), null);
  assert.equal(RemoteLink.parsePairingLink('#other=1'), null);
  assert.equal(RemoteLink.parsePairingLink('ftp://100.85.12.34:8780/#code=123456'), null);

  // Private RFC1918 IPs for hotspot / Bluetooth tethering
  for (const privIp of ['192.168.43.10', '172.20.10.2', '10.0.0.5']) {
    const privLink = RemoteLink.buildPairingLink({ ip: privIp, port: 8780, code: '654321' });
    assert.equal(privLink, `http://${privIp}:8780/#code=654321`);
    assert.deepEqual(RemoteLink.parsePairingLink(privLink), { ip: privIp, port: '8780', code: '654321' });
  }
});

test('QR encoder is deterministic and decodable for pairing URLs', () => {
  const sample = 'http://100.85.12.34:8780/#code=654321';
  const qr1 = QrCode.encodeQr(sample);
  const qr2 = QrCode.encodeQr(sample);
  assert.equal(qr1.version, qr2.version);
  assert.equal(qr1.mask, qr2.mask);
  assert.deepEqual(qr1.modules, qr2.modules);
  assert.equal(qr1.size, qr1.version * 4 + 17);
  // Dark module at (size - 8, 8)
  assert.equal(qr1.modules[qr1.size - 8][8], true);

  const svg = QrCode.renderQrSvg(sample, { size: 176, margin: 4 });
  assert.match(svg, /^<svg /);
  assert.ok(svg.includes('role="img"'));
  assert.ok(svg.includes('<path d="M'));

  // Decode with OpenCV if available on host
  const payload = JSON.stringify([
    { text: 'HELLO WORLD', modules: QrCode.encodeQr('HELLO WORLD').modules },
    { text: sample, modules: qr1.modules },
    { text: 'http://100.120.45.67:9123/#code=a%20b%26c%3D1', modules: QrCode.encodeQr('http://100.120.45.67:9123/#code=a%20b%26c%3D1').modules },
  ]);
  const py = [
    'import json, sys',
    'try:',
    '  import cv2, numpy as np',
    'except Exception:',
    '  print("SKIP_CV2"); sys.exit(0)',
    'det = cv2.QRCodeDetector()',
    'items = json.loads(sys.stdin.read())',
    'for item in items:',
    '  m = item["modules"]',
    '  n = len(m)',
    '  pad = 8',
    '  scale = 8',
    '  img = np.full(((n + pad*2)*scale, (n + pad*2)*scale), 255, dtype=np.uint8)',
    '  for r in range(n):',
    '    for c in range(n):',
    '      if m[r][c]:',
    '        y = (r + pad)*scale; x = (c + pad)*scale',
    '        img[y:y+scale, x:x+scale] = 0',
    '  data, _, _ = det.detectAndDecode(img)',
    '  assert data == item["text"], f"expected {item[\'text\']!r}, got {data!r}"',
    'print("DECODE_OK")',
  ].join('\n');
  const res = spawnSync('python3', ['-c', py], { input: payload, encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr || res.stdout);
  assert.match(res.stdout, /DECODE_OK|SKIP_CV2/);
});

test('phone page reads #code from hash, stores it, strips hash via replaceState, and auto-connects', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'remote', 'index.html'), 'utf8');
  const linkJs = fs.readFileSync(path.join(__dirname, '..', 'src', 'core', 'remote-link.js'), 'utf8');
  const injected = html.replace('/*__REMOTE_LINK__*/', linkJs);

  const scriptMatches = [...injected.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(scriptMatches.length, 2);

  const storage = new Map();
  let replacedUrl = null;
  const sentMessages = [];
  const makeEl = () => ({
    textContent: '',
    className: '',
    value: '',
    innerHTML: '',
    classList: { add() {}, remove() {}, toggle() {} },
    addEventListener() {},
    appendChild() {},
  });
  const elements = new Map();
  const getEl = (id) => {
    if (!elements.has(id)) elements.set(id, makeEl());
    return elements.get(id);
  };

  class FakeWebSocket {
    constructor(url) {
      this.url = url;
      this.readyState = 1;
      this.listeners = {};
      FakeWebSocket.instances.push(this);
    }
    addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
    send(data) { sentMessages.push(JSON.parse(data)); }
    close() {}
    emitOpen() { (this.listeners.open || []).forEach((fn) => fn()); }
  }
  FakeWebSocket.OPEN = 1;
  FakeWebSocket.instances = [];

  const sandbox = {
    location: { protocol: 'http:', host: '100.85.12.34:8780', pathname: '/', search: '', hash: '#code=654321' },
    history: { replaceState(_s, _t, url) { replacedUrl = url; sandbox.location.hash = ''; } },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k),
    },
    document: { getElementById: getEl, createElement: makeEl },
    WebSocket: FakeWebSocket,
    setTimeout,
    clearTimeout,
    console,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(scriptMatches[0][1], sandbox);
  vm.runInContext(scriptMatches[1][1], sandbox);

  assert.equal(storage.get('mw_remote_code'), '654321');
  assert.equal(replacedUrl, '/');
  assert.equal(sandbox.location.hash, '');
  assert.equal(FakeWebSocket.instances.length, 1);
  assert.equal(FakeWebSocket.instances[0].url, 'ws://100.85.12.34:8780/');
  FakeWebSocket.instances[0].emitOpen();
  assert.deepEqual(sentMessages, [{ cmd: 'auth', code: '654321' }]);
});

test('instructions panel shows QR only when remote is ON and Tailscale IP exists', () => {
  const buildHtml = loadInstructionsFn();

  const onWithTs = buildHtml(
    {
      running: true,
      mode: 'tailscale',
      tailscaleIp: '100.85.12.34',
      displayIp: '100.85.12.34',
      port: 8780,
      url: 'http://100.85.12.34:8780/',
      code: '654321',
      connectedCount: 0,
      warning: '',
    },
    { wsPort: 8780, pairingCode: '654321' }
  );
  assert.ok(onWithTs.includes('<svg '));
  assert.ok(onWithTs.includes('m-ws-copy-link'));

  const offWithTs = buildHtml(
    {
      running: false,
      mode: 'tailscale',
      tailscaleIp: '100.85.12.34',
      displayIp: '100.85.12.34',
      port: 8780,
      url: 'http://100.85.12.34:8780/',
      code: '654321',
      connectedCount: 0,
      warning: '',
    },
    { wsPort: 8780, pairingCode: '654321' }
  );
  assert.ok(!offWithTs.includes('<svg '));
  assert.match(offWithTs, /Turn Remote ON/i);

  const onOffline = buildHtml(
    {
      running: true,
      mode: 'offline',
      tailscaleIp: '',
      displayIp: '192.168.43.10',
      host: '192.168.43.10',
      port: 8780,
      url: 'http://192.168.43.10:8780/',
      code: '654321',
      connectedCount: 0,
      warning: OFFLINE_WARNING,
    },
    { wsPort: 8780, pairingCode: '654321' }
  );
  assert.ok(onOffline.includes('<svg '), 'offline mode should render QR code for private IP');
  assert.ok(onOffline.includes('Offline (hotspot/Bluetooth)'));
  assert.ok(onOffline.includes('192.168.43.10'));
  assert.ok(onOffline.includes('Bluetooth tethering'));
  assert.ok(onOffline.includes('AP isolation'));

  const onLanOnly = buildHtml(
    {
      running: true,
      mode: 'lan',
      tailscaleIp: '',
      displayIp: '192.168.1.50',
      port: 8780,
      url: 'http://192.168.1.50:8780/',
      code: '654321',
      connectedCount: 0,
      warning: 'LAN mode enabled',
    },
    { wsPort: 8780, pairingCode: '654321' }
  );
  assert.ok(!onLanOnly.includes('<svg '));
  assert.match(onLanOnly, /LAN mode/i);

  const onLocalOnly = buildHtml(
    {
      running: true,
      mode: 'loopback',
      tailscaleIp: '',
      displayIp: '127.0.0.1',
      port: 8780,
      url: 'http://127.0.0.1:8780/',
      code: '654321',
      connectedCount: 0,
      warning: TAILSCALE_WARNING,
    },
    { wsPort: 8780, pairingCode: '654321' }
  );
  assert.ok(!onLocalOnly.includes('<svg '));
  assert.match(onLocalOnly, /localhost only/i);
});
