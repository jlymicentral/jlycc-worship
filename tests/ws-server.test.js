'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { WebSocket } = require('ws');
const { createPresentationState } = require('../src/main/state');
const { createWsControlServer } = require('../src/main/ws-server');

function connectClient(port) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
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
      if (msg.type === 'state') return; // skip async broadcast frames
      ws.off('message', onMessage);
      ws.off('error', onError);
      resolve(msg);
    };
    ws.on('message', onMessage);
    ws.once('error', onError);
    ws.send(typeof payload === 'string' ? payload : JSON.stringify(payload));
  });
}

test('ws-server rejects wrong pairing code and accepts valid commands on ephemeral port', async () => {
  const presState = createPresentationState();
  presState.addScheduleItem({
    id: 'item-1',
    type: 'song',
    title: 'Song A',
    slides: [
      { label: 'V1', text: 'Slide 1' },
      { label: 'V2', text: 'Slide 2' },
    ],
  });
  presState.addScheduleItem({
    id: 'item-2',
    type: 'song',
    title: 'Song B',
    slides: [{ label: 'V1', text: 'Song B Slide 1' }],
  });

  const server = createWsControlServer({
    host: '127.0.0.1',
    port: 0, // ephemeral port
    getPairingCode: () => '987654',
    presentationState: presState,
  });

  const { port } = await server.start();
  assert.ok(port > 0);

  const ws = await connectClient(port);
  try {
    // Malformed JSON rejected
    const badJson = await sendAndWait(ws, 'not-json');
    assert.equal(badJson.ok, false);

    // Wrong pairing code rejected
    const badAuth = await sendAndWait(ws, { cmd: 'next', code: '000000' });
    assert.equal(badAuth.ok, false);
    assert.match(badAuth.error, /pairing code/i);

    // Correct pairing code authenticates
    const authOk = await sendAndWait(ws, { cmd: 'auth', code: '987654' });
    assert.equal(authOk.ok, true);
    assert.equal(authOk.cmd, 'auth');

    // next (starts live on preview item 0 slide 0)
    const r1 = await sendAndWait(ws, { cmd: 'next' });
    assert.equal(r1.ok, true);
    assert.equal(r1.state.liveItemIndex, 0);
    assert.equal(r1.state.liveSlideIndex, 0);

    // next (moves to slide 1)
    const r2 = await sendAndWait(ws, { cmd: 'next' });
    assert.equal(r2.ok, true);
    assert.equal(r2.state.liveSlideIndex, 1);

    // prev (back to slide 0)
    const r3 = await sendAndWait(ws, { cmd: 'prev' });
    assert.equal(r3.ok, true);
    assert.equal(r3.state.liveSlideIndex, 0);

    // nextItem (moves to item 1)
    const r4 = await sendAndWait(ws, { cmd: 'nextItem' });
    assert.equal(r4.ok, true);
    assert.equal(r4.state.liveItemIndex, 1);

    // prevItem (back to item 0)
    const r5 = await sendAndWait(ws, { cmd: 'prevItem' });
    assert.equal(r5.ok, true);
    assert.equal(r5.state.liveItemIndex, 0);

    // clear, logo, black
    const rClear = await sendAndWait(ws, { cmd: 'clear' });
    assert.equal(rClear.state.clear, true);
    const rLogo = await sendAndWait(ws, { cmd: 'logo' });
    assert.equal(rLogo.state.logo, true);
    assert.equal(rLogo.state.clear, false);
    const rBlack = await sendAndWait(ws, { cmd: 'black' });
    assert.equal(rBlack.state.black, true);
    assert.equal(rBlack.state.logo, false);

    // getState
    const rState = await sendAndWait(ws, { cmd: 'getState' });
    assert.equal(rState.ok, true);
    assert.equal(rState.state.black, true);
  } finally {
    ws.close();
    await server.stop();
  }
});

test('ws-server rejects non-allowlisted Origin header', async () => {
  const presState = createPresentationState();
  const server = createWsControlServer({
    host: '127.0.0.1',
    port: 0,
    getPairingCode: () => '123456',
    presentationState: presState,
    allowedOrigins: ['https://trusted.local'],
  });
  const { port } = await server.start();

  try {
    // Disallowed browser Origin must be rejected during handshake
    await assert.rejects(
      () =>
        new Promise((resolve, reject) => {
          const ws = new WebSocket(`ws://127.0.0.1:${port}`, {
            headers: { Origin: 'https://evil.example' },
          });
          ws.once('open', () => {
            ws.close();
            resolve();
          });
          ws.once('error', reject);
        }),
      /403/
    );

    // Allowlisted Origin succeeds
    const okWs = await new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}`, {
        headers: { Origin: 'https://trusted.local' },
      });
      ws.once('open', () => resolve(ws));
      ws.once('error', reject);
    });
    okWs.close();
  } finally {
    await server.stop();
  }
});

test('ws-server throttles failed pairing attempts per IP and closes socket', async () => {
  const presState = createPresentationState();
  const server = createWsControlServer({
    host: '127.0.0.1',
    port: 0,
    getPairingCode: () => '555666',
    presentationState: presState,
    maxFailedAttempts: 5,
    throttleWindowMs: 60_000,
  });
  const { port } = await server.start();

  try {
    const ws = await connectClient(port);
    const closed = new Promise((resolve) => ws.once('close', (code) => resolve(code)));

    for (let i = 0; i < 4; i += 1) {
      const res = await sendAndWait(ws, { cmd: 'auth', code: '000000' });
      assert.equal(res.ok, false);
      assert.match(res.error, /pairing code/i);
    }

    const fifth = await sendAndWait(ws, { cmd: 'auth', code: '000000' });
    assert.equal(fifth.ok, false);
    assert.match(fifth.error, /too many failed attempts/i);

    const closeCode = await closed;
    assert.equal(closeCode, 1008);

    // Subsequent connection from same IP is rejected while throttled
    await assert.rejects(
      () => connectClient(port),
      /429/
    );
  } finally {
    await server.stop();
  }
});
