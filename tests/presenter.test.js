'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const {
  HARD_EXPIRY_MS,
  generatePresenterToken,
  hashPresenterToken,
  verifyPresenterToken,
  escapeHtml,
  formatRemaining,
  isShareExpired,
  computeExtendExpiry,
  isItemInScope,
  derivePresenterState,
  validatePresenterAction,
  buildTailscaleFunnelInfo,
  parseTailscaleFunnelUrl,
} = require('../src/core/presenter-share');
const { createStore } = require('../src/db/store');
const { createPresentationState } = require('../src/main/state');
const { createCommands } = require('../src/main/commands');
const { createApiServer } = require('../src/main/api-server');
const { createPresenterServer, EXPIRED_MSG } = require('../src/main/presenter-server');
const { TOOLS } = require('../src/mcp/server');

function makeTempDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jlyw-presenter-test-'));
  const dbPath = path.join(dir, 'test.db');
  return {
    dbPath,
    cleanup() {
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
    },
  };
}

function makeSampleSchedule() {
  return {
    title: 'Sunday Service',
    items: [
      {
        id: 'item-1',
        type: 'song',
        refId: 'song-1',
        title: 'Shared Song <script>alert(1)</script>',
        slides: [
          { label: 'V1', text: 'Line 1 <b>bold</b>' },
          { label: 'V2', text: 'Line 2' },
          { label: 'V3', text: 'Line 3' },
        ],
      },
      {
        id: 'item-2',
        type: 'song',
        refId: 'song-2',
        title: 'Private Operator Song',
        slides: [
          { label: 'V1', text: 'Secret slide' },
        ],
      },
    ],
  };
}

test('token generation, SHA-256 hashing, and constant-time compare', () => {
  const tok1 = generatePresenterToken();
  const tok2 = generatePresenterToken();
  assert.notEqual(tok1, tok2);
  assert.match(tok1, /^[A-Za-z0-9_-]+$/);
  // 128-bit base64url is 22 chars
  assert.equal(tok1.length, 22);

  const hash = hashPresenterToken(tok1);
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.equal(verifyPresenterToken(tok1, hash), true);
  assert.equal(verifyPresenterToken(tok2, hash), false);
  assert.equal(verifyPresenterToken('', hash), false);
  assert.equal(verifyPresenterToken('bad!token', hash), false);
});

test('XSS escaping helper escapes HTML special chars', () => {
  const out = escapeHtml(`<script>alert("x" & 'y')</script>`);
  assert.equal(out, '&lt;script&gt;alert(&quot;x&quot; &amp; &#39;y&#39;)&lt;/script&gt;');
});

test('expiry with fake clock: click-start, 96h hard cap, extend max once, expire on restart', () => {
  const tmp = makeTempDb();
  let fakeNow = Date.parse('2026-01-05T08:00:00.000Z');
  try {
    const store = createStore(tmp.dbPath);
    // Create with shorter 48h TTL to verify single extend up to 96h cap
    const { share, token } = store.createPresenterShare(
      { label: 'Pastor Mike', itemIds: ['item-1'] },
      { nowMs: fakeNow, ttlMs: 48 * 3600 * 1000 }
    );
    assert.equal(Date.parse(share.createdAt), fakeNow);
    assert.equal(Date.parse(share.expiresAt), fakeNow + 48 * 3600 * 1000);
    assert.equal(formatRemaining(Date.parse(share.expiresAt), fakeNow), 'expires in 2d 0h');

    // Extend once succeeds (+24h -> 72h)
    const ext1 = store.extendPresenterShare(share.id, { nowMs: fakeNow });
    assert.equal(ext1.ok, true);
    assert.equal(ext1.share.extendedCount, 1);
    assert.equal(Date.parse(ext1.share.expiresAt), fakeNow + 72 * 3600 * 1000);

    // Second extend rejected (max once)
    const ext2 = store.extendPresenterShare(share.id, { nowMs: fakeNow });
    assert.equal(ext2.ok, false);

    // Default 96h share cannot be extended beyond 96h hard cap
    const { share: share96 } = store.createPresenterShare(
      { label: 'Hard Cap', itemIds: ['item-1'] },
      { nowMs: fakeNow }
    );
    assert.equal(Date.parse(share96.expiresAt), fakeNow + HARD_EXPIRY_MS);
    assert.equal(computeExtendExpiry(share96, fakeNow).ok, false);

    // Raw token is NOT stored in SQLite
    const rawDb = new DatabaseSync(tmp.dbPath);
    const row = rawDb.prepare('SELECT token_hash FROM presenter_shares WHERE id = ?').get(share.id);
    rawDb.close();
    assert.equal(row.token_hash, hashPresenterToken(token));
    assert.notEqual(row.token_hash, token);

    // Advance past 96h -> expire on next startup
    fakeNow += HARD_EXPIRY_MS + 1000;
    assert.equal(isShareExpired(share96, fakeNow), true);
    const expired = store.expireStalePresenterShares(fakeNow);
    assert.equal(expired.length, 2);
    assert.ok(store.getPresenterShareById(share96.id).revokedAt);

    store.close();
  } finally {
    tmp.cleanup();
  }
});

test('persistence round trip stores hashed tokens only across reopen', () => {
  const tmp = makeTempDb();
  let savedId;
  let savedToken;
  try {
    const s1 = createStore(tmp.dbPath);
    const created = s1.createPresenterShare({ label: 'Sunday Speaker', itemIds: ['item-1'] });
    savedId = created.share.id;
    savedToken = created.token;
    s1.close();

    const s2 = createStore(tmp.dbPath);
    const found = s2.findPresenterShareByToken(savedToken);
    assert.ok(found);
    assert.equal(found.id, savedId);
    assert.equal(found.label, 'Sunday Speaker');
    assert.equal(found.tokenHash, hashPresenterToken(savedToken));
    assert.equal(s2.findPresenterShareByToken('wrong-token-value'), null);
    s2.close();
  } finally {
    tmp.cleanup();
  }
});

test('state machine: preview -> unlocked -> locked, handover/take back, requireRequest', () => {
  const schedule = makeSampleSchedule();
  const baseShare = {
    id: 'share-1',
    label: 'Speaker',
    scope: { collectionIds: [], itemIds: ['item-1'] },
    createdAt: new Date(0).toISOString(),
    expiresAt: new Date(HARD_EXPIRY_MS).toISOString(),
    revokedAt: null,
    handoverActive: false,
    requireRequest: false,
  };

  // Default: preview
  assert.equal(derivePresenterState(baseShare, { liveItem: null, nowMs: 1000 }), 'preview');
  assert.equal(derivePresenterState(baseShare, { liveItem: schedule.items[1], nowMs: 1000 }), 'preview');

  // Operator plays shared item -> unlocked
  assert.equal(derivePresenterState(baseShare, { liveItem: schedule.items[0], nowMs: 1000 }), 'unlocked');

  // Live item leaves scope after having been unlocked -> locked
  assert.equal(derivePresenterState(baseShare, { liveItem: schedule.items[1], nowMs: 1000, wasUnlocked: true }), 'locked');

  // Explicit handover unlocks even if requireRequest is ON
  const reqShare = { ...baseShare, requireRequest: true, handoverActive: false };
  assert.equal(derivePresenterState(reqShare, { liveItem: schedule.items[0], nowMs: 1000 }), 'preview');
  assert.equal(derivePresenterState({ ...reqShare, handoverActive: true }, { liveItem: schedule.items[0], nowMs: 1000 }), 'unlocked');

  // Take back locks again
  assert.equal(derivePresenterState(reqShare, { liveItem: schedule.items[0], nowMs: 1000, wasUnlocked: true }), 'locked');

  // Action validation rejects operator commands & out-of-scope targets
  assert.equal(validatePresenterAction({ action: 'black' }, { share: baseShare, presenterState: 'unlocked', liveItem: schedule.items[0], nowMs: 1000 }).status, 403);
  assert.equal(validatePresenterAction({ action: 'logo' }, { share: baseShare, presenterState: 'unlocked', liveItem: schedule.items[0], nowMs: 1000 }).status, 403);
  assert.equal(validatePresenterAction({ action: 'clear' }, { share: baseShare, presenterState: 'unlocked', liveItem: schedule.items[0], nowMs: 1000 }).status, 403);
  assert.equal(validatePresenterAction({ action: 'next', itemId: 'item-2' }, { share: baseShare, presenterState: 'unlocked', liveItem: schedule.items[0], nowMs: 1000 }).status, 403);
  assert.equal(validatePresenterAction({ action: 'jump', slideIndex: 99 }, { share: baseShare, presenterState: 'unlocked', liveItem: schedule.items[0], nowMs: 1000 }).status, 403);
  assert.equal(validatePresenterAction({ action: 'jump', itemId: 'item-1', slideIndex: 1 }, { share: baseShare, presenterState: 'unlocked', liveItem: schedule.items[0], nowMs: 1000 }).ok, true);
  assert.equal(validatePresenterAction({ action: 'next' }, { share: baseShare, presenterState: 'locked', liveItem: schedule.items[0], nowMs: 1000 }).status, 403);
});

test('real HTTP presenter server: scope, XSS escaping, security headers, revoke -> 410, listener separation, rate lockout', async () => {
  const tmp = makeTempDb();
  let fakeNow = Date.parse('2026-01-05T10:00:00.000Z');
  const store = createStore(tmp.dbPath);
  const presState = createPresentationState(makeSampleSchedule());
  const server = createPresenterServer({
    host: '127.0.0.1',
    port: 0,
    store,
    presentationState: presState,
    now: () => fakeNow,
    badTokenMaxAttempts: 3,
    badTokenWindowMs: 60_000,
    badTokenLockoutMs: 60_000,
  });

  try {
    const info = await server.start();
    const base = `http://${info.host}:${info.port}`;
    const { share, token } = store.createPresenterShare(
      { label: 'Pastor <script>evil()</script>', itemIds: ['item-1'] },
      { nowMs: fakeNow }
    );

    // Listener separation: operator routes blocked on presenter port
    for (const opPath of ['/state', '/songs', '/settings', '/openapi.json', '/live/black', '/shares']) {
      const r = await fetch(`${base}${opPath}`);
      assert.equal(r.status, 403, `Expected 403 for operator path ${opPath} on presenter port`);
    }

    // Presenter HTML page: 200, CSP + security headers, escaped label/title, no private item
    const pageRes = await fetch(`${base}/p/${token}`);
    assert.equal(pageRes.status, 200);
    assert.ok(pageRes.headers.get('content-security-policy'));
    assert.equal(pageRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(pageRes.headers.get('x-frame-options'), 'DENY');
    assert.equal(pageRes.headers.get('referrer-policy'), 'no-referrer');
    const html = await pageRes.text();
    assert.ok(!html.includes('<script>evil()</script>'));
    assert.ok(!html.includes('<script>alert(1)</script>'));
    assert.ok(!html.includes('Private Operator Song'));

    // Preview state: only item-1 returned, controls locked
    const st1 = await (await fetch(`${base}/p/${token}/state`)).json();
    assert.equal(st1.state.presenterState, 'preview');
    assert.equal(st1.state.items.length, 1);
    assert.equal(st1.state.items[0].id, 'item-1');

    // Action blocked while preview
    const actLocked = await fetch(`${base}/p/${token}/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'next' }),
    });
    assert.equal(actLocked.status, 403);

    // Go live on shared item -> unlocked
    presState.goLive(0, 0);
    const st2 = await (await fetch(`${base}/p/${token}/state`)).json();
    assert.equal(st2.state.presenterState, 'unlocked');

    // Next slide works inside shared scope
    const actNext = await fetch(`${base}/p/${token}/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'next' }),
    });
    assert.equal(actNext.status, 200);
    assert.equal(presState.getSnapshot().liveSlideIndex, 1);

    // Operator command rejected with 403
    const actBlack = await fetch(`${base}/p/${token}/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'black' }),
    });
    assert.equal(actBlack.status, 403);

    // Jump outside scope rejected with 403
    const actBadJump = await fetch(`${base}/p/${token}/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'jump', itemId: 'item-2', slideIndex: 0 }),
    });
    assert.equal(actBadJump.status, 403);

    // Move live to private item -> controls lock again
    presState.goLive(1, 0);
    const st3 = await (await fetch(`${base}/p/${token}/state`)).json();
    assert.equal(st3.state.presenterState, 'locked');

    // Revoke -> 410 page with exact message
    store.revokePresenterShare(share.id, { nowMs: fakeNow });
    const revRes = await fetch(`${base}/p/${token}`);
    assert.equal(revRes.status, 410);
    const revHtml = await revRes.text();
    assert.ok(revHtml.includes(EXPIRED_MSG));

    // Rate limit & lockout after repeated bad tokens
    const bad1 = await fetch(`${base}/p/invalidtoken111111`);
    const bad2 = await fetch(`${base}/p/invalidtoken222222`);
    const bad3 = await fetch(`${base}/p/invalidtoken333333`);
    assert.equal(bad1.status, 404);
    assert.equal(bad2.status, 404);
    assert.equal(bad3.status, 429);
  } finally {
    await server.stop();
    store.close();
    tmp.cleanup();
  }
});

test('operator REST API & MCP expose createShare/listShares/revokeShare/handover', async () => {
  const tmp = makeTempDb();
  const store = createStore(tmp.dbPath);
  const presState = createPresentationState(makeSampleSchedule());
  const commands = createCommands({ store, presState });
  const api = createApiServer({ host: '127.0.0.1', port: 0, store, commands });
  const { token: writeTok } = store.createToken({ name: 'test-op', scope: 'write' });

  try {
    const { host, port } = await api.start();
    const base = `http://${host}:${port}`;
    const headers = { Authorization: `Bearer ${writeTok}`, 'Content-Type': 'application/json' };

    // MCP tool definitions present
    const toolNames = new Set(TOOLS.map((t) => t.name));
    assert.ok(toolNames.has('create_share'));
    assert.ok(toolNames.has('list_shares'));
    assert.ok(toolNames.has('revoke_share'));
    assert.ok(toolNames.has('handover_share'));

    // Create
    const cRes = await fetch(`${base}/shares`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ label: 'API Share', itemIds: ['item-1'] }),
    });
    assert.equal(cRes.status, 201);
    const created = await cRes.json();
    assert.equal(created.ok, true);
    assert.ok(created.share.id);
    assert.equal(created.share.tokenHash, undefined);

    // List
    const lRes = await fetch(`${base}/shares`, { headers });
    assert.equal(lRes.status, 200);
    const listed = await lRes.json();
    assert.equal(listed.shares.length, 1);
    assert.equal(listed.shares[0].tokenHash, undefined);

    // Handover
    const hRes = await fetch(`${base}/shares/${created.share.id}/handover`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ active: true }),
    });
    assert.equal(hRes.status, 200);
    const handed = await hRes.json();
    assert.equal(handed.share.handoverActive, true);

    // Revoke
    const rRes = await fetch(`${base}/shares/${created.share.id}`, {
      method: 'DELETE',
      headers,
    });
    assert.equal(rRes.status, 200);
    const revoked = await rRes.json();
    assert.ok(revoked.share.revokedAt);
  } finally {
    await api.stop();
    store.close();
    tmp.cleanup();
  }
});

test('Tailscale Funnel helper scopes command strictly to presenter port', () => {
  const info = buildTailscaleFunnelInfo(8785, { installed: true, activeUrl: '' });
  assert.equal(info.enableCmd, 'tailscale funnel --bg 8785');
  assert.equal(info.disableCmd, 'tailscale funnel --bg off');
  assert.ok(info.warning.includes('same network'));

  const parsed = parseTailscaleFunnelUrl('https://my-host.tail1234.ts.net (Funnel on)\n|-- / proxy http://127.0.0.1:8785', 8785);
  assert.equal(parsed, 'https://my-host.tail1234.ts.net');
  const mismatch = parseTailscaleFunnelUrl('https://my-host.tail1234.ts.net\n|-- / proxy http://127.0.0.1:9999', 8785);
  assert.equal(mismatch, '');
});

test('collection scope matches songs belonging to shared collection', () => {
  const cols = new Map([['col-1', { id: 'col-1', songIds: ['song-1'] }]]);
  const schedule = makeSampleSchedule();
  assert.equal(isItemInScope(schedule.items[0], { collectionIds: ['col-1'], itemIds: [] }, cols), true);
  assert.equal(isItemInScope(schedule.items[1], { collectionIds: ['col-1'], itemIds: [] }, cols), false);
});
