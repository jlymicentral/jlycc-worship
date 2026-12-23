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

test('ws-server default empty allowlist rejects Origin null and file://', async () => {
  const presState = createPresentationState();
  const server = createWsControlServer({
    host: '127.0.0.1',
    port: 0,
    getPairingCode: () => '123456',
    presentationState: presState,
  });
  const { port } = await server.start();

  try {
    for (const origin of ['null', 'file://', 'https://evil.example']) {
      await assert.rejects(
        () =>
          new Promise((resolve, reject) => {
            const ws = new WebSocket(`ws://127.0.0.1:${port}`, {
              headers: { Origin: origin },
            });
            ws.once('open', () => {
              ws.close();
              resolve();
            });
            ws.once('error', reject);
          }),
        /403/,
        `expected 403 for Origin: ${origin}`
      );
    }

    // Native client with no Origin header succeeds
    const ws = await connectClient(port);
    ws.close();
  } finally {
    await server.stop();
  }
});

test('ws-server global failed-attempt cap locks pairing and invokes onLockout', async () => {
  const presState = createPresentationState();
  let lockoutCount = 0;
  const server = createWsControlServer({
    host: '127.0.0.1',
    port: 0,
    getPairingCode: () => '777888',
    presentationState: presState,
    maxFailedAttempts: 10, // higher than global cap so global triggers first
    maxGlobalFailedAttempts: 3,
    throttleWindowMs: 60_000,
    onLockout: () => {
      lockoutCount += 1;
    },
  });
  const { port } = await server.start();

  try {
    const ws = await connectClient(port);
    const closed = new Promise((resolve) => ws.once('close', (code) => resolve(code)));

    assert.equal((await sendAndWait(ws, { cmd: 'auth', code: '000001' })).ok, false);
    assert.equal((await sendAndWait(ws, { cmd: 'auth', code: '000002' })).ok, false);
    const third = await sendAndWait(ws, { cmd: 'auth', code: '000003' });
    assert.equal(third.ok, false);
    assert.match(third.error, /locked/i);

    assert.equal(await closed, 1008);
    assert.equal(server.isLockedOut(), true);
    assert.equal(lockoutCount, 1);

    // Subsequent connections rejected while locked
    await assert.rejects(() => connectClient(port), /429/);

    // Unlock restores access
    server.unlock();
    assert.equal(server.isLockedOut(), false);
    const ws2 = await connectClient(port);
    const okAuth = await sendAndWait(ws2, { cmd: 'auth', code: '777888' });
    assert.equal(okAuth.ok, true);
    ws2.close();
  } finally {
    await server.stop();
  }
});

test('ws-server lockout keeps already-paired client connected, blocks new clients, and re-enable rotates code', async () => {
  const presState = createPresentationState();
  presState.addScheduleItem({
    id: 'item-1',
    type: 'song',
    title: 'Amazing Grace',
    slides: [
      { label: 'V1', text: 'Slide 1' },
      { label: 'V2', text: 'Slide 2' },
    ],
  });

  let pairingCode = '112233';
  let lockoutCount = 0;
  const server = createWsControlServer({
    host: '127.0.0.1',
    port: 0,
    getPairingCode: () => pairingCode,
    presentationState: presState,
    maxFailedAttempts: 10,
    maxGlobalFailedAttempts: 3,
    throttleWindowMs: 60_000,
    onLockout: () => {
      lockoutCount += 1;
    },
  });
  const { port } = await server.start();

  try {
    // 1. Pair a legitimate remote before lockout
    const paired = await connectClient(port);
    const authPaired = await sendAndWait(paired, { cmd: 'auth', code: pairingCode });
    assert.equal(authPaired.ok, true);

    // 2. Trigger global lockout from an unauthenticated attacker socket
    const attacker = await connectClient(port);
    const attackerClosed = new Promise((resolve) => attacker.once('close', (code) => resolve(code)));
    assert.equal((await sendAndWait(attacker, { cmd: 'auth', code: '999991' })).ok, false);
    assert.equal((await sendAndWait(attacker, { cmd: 'auth', code: '999992' })).ok, false);
    const third = await sendAndWait(attacker, { cmd: 'auth', code: '999993' });
    assert.equal(third.ok, false);
    assert.match(third.error, /locked/i);
    assert.equal(await attackerClosed, 1008);
    assert.equal(server.isLockedOut(), true);
    assert.equal(lockoutCount, 1);

    // 3. Pairing code was NOT rotated during lockout
    assert.equal(pairingCode, '112233');

    // 4. Already-paired client survives lockout and can still control slides
    assert.equal(paired.readyState, WebSocket.OPEN);
    assert.equal(server.getConnectedCount(), 1);
    const liveRes = await sendAndWait(paired, { cmd: 'next' });
    assert.equal(liveRes.ok, true);
    assert.equal(liveRes.state.liveSlideIndex, 0);

    // 5. New client is rejected during lockout
    await assert.rejects(() => connectClient(port), /429/);

    // 6. Operator re-enables pairing: rotate code and unlock
    pairingCode = '445566';
    server.unlock();
    assert.equal(server.isLockedOut(), false);

    // Old code no longer works for a new client
    const newClient = await connectClient(port);
    const oldCodeAuth = await sendAndWait(newClient, { cmd: 'auth', code: '112233' });
    assert.equal(oldCodeAuth.ok, false);
    assert.match(oldCodeAuth.error, /pairing code/i);

    // Rotated code works for a new client
    const newCodeAuth = await sendAndWait(newClient, { cmd: 'auth', code: '445566' });
    assert.equal(newCodeAuth.ok, true);

    newClient.close();
    paired.close();
  } finally {
    await server.stop();
  }
});
