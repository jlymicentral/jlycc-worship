'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { DatabaseSync } = require('node:sqlite');

const { createStore } = require('../src/db/store');
const { createPresentationState } = require('../src/main/state');
const { createCommands } = require('../src/main/commands');
const { createApiServer, buildOpenApiSpec } = require('../src/main/api-server');
const { createFakeJlyccSource } = require('../src/connectors/jlycc-app');
const { normalizeBibleJson } = require('../src/core/scripture');

function loadKjvBible() {
  const p = path.join(__dirname, '..', 'assets', 'bibles', 'kjv.json');
  const raw = JSON.parse(fs.readFileSync(p, 'utf8'));
  return normalizeBibleJson(raw, { id: 'kjv', shortName: 'KJV', name: 'King James Version' });
}

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'jlyw-api-test-'));
}

async function req(baseUrl, method, route, { token, body, headers = {} } = {}) {
  const h = { ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  if (body !== undefined && !h['Content-Type']) h['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers: h,
    body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, headers: res.headers, json };
}

test('api-server auth, scopes, hashed token storage, and audit log', async () => {
  const dir = makeTempDir();
  const dbPath = path.join(dir, 'test.db');
  const store = createStore(dbPath);
  const presState = createPresentationState();
  const commands = createCommands({ store, presState, getBible: () => loadKjvBible() });
  const server = createApiServer({ host: '127.0.0.1', port: 0, store, commands });
  const { port } = await server.start();
  const base = `http://127.0.0.1:${port}`;

  try {
    const readTok = store.createToken({ name: 'reader', scope: 'read' });
    const liveTok = store.createToken({ name: 'operator', scope: 'live' });
    const writeTok = store.createToken({ name: 'agent', scope: 'write' });

    // Token must be stored SHA-256 hashed, NOT plaintext
    const rawDb = new DatabaseSync(dbPath);
    const rows = rawDb.prepare('SELECT token_hash FROM api_tokens').all();
    rawDb.close();
    assert.equal(rows.length, 3);
    for (const row of rows) {
      assert.match(row.token_hash, /^[0-9a-f]{64}$/);
      assert.notEqual(row.token_hash, readTok.token);
      assert.notEqual(row.token_hash, liveTok.token);
      assert.notEqual(row.token_hash, writeTok.token);
    }

    // No token -> 401
    assert.equal((await req(base, 'GET', '/state')).status, 401);
    // Wrong token -> 401
    assert.equal((await req(base, 'GET', '/state', { token: 'jlyw_wrong' })).status, 401);

    // read token can GET, cannot live or write (403)
    assert.equal((await req(base, 'GET', '/state', { token: readTok.token })).status, 200);
    assert.equal((await req(base, 'POST', '/songs', { token: readTok.token, body: { title: 'Nope' } })).status, 403);
    assert.equal((await req(base, 'POST', '/live/black', { token: readTok.token, body: {} })).status, 403);

    // live token can live, cannot write (403)
    assert.equal((await req(base, 'POST', '/live/black', { token: liveTok.token, body: {} })).status, 200);
    assert.equal((await req(base, 'POST', '/songs', { token: liveTok.token, body: { title: 'Nope' } })).status, 403);

    // write token can do everything
    assert.equal((await req(base, 'POST', '/songs', { token: writeTok.token, body: { title: 'Allowed' } })).status, 201);

    // Revoked token -> 401
    store.revokeToken(readTok.id);
    assert.equal((await req(base, 'GET', '/state', { token: readTok.token })).status, 401);

    // Audit log recorded mutations
    const audit = store.listAuditLog(20);
    assert.ok(audit.length >= 4);
    assert.ok(audit.some((a) => a.method === 'POST' && a.path === '/songs' && a.status === 201));
    assert.ok(audit.some((a) => a.method === 'POST' && a.path === '/songs' && a.status === 403));
  } finally {
    await server.stop();
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('api-server enforces scopes on EVERY route from OpenAPI spec', async () => {
  const dir = makeTempDir();
  const store = createStore(path.join(dir, 'scopes.db'));
  const presState = createPresentationState();
  const commands = createCommands({
    store,
    presState,
    schedulesDir: path.join(dir, 'schedules'),
    approvedSongsRoots: [path.join(dir, 'songs')],
  });
  const server = createApiServer({ host: '127.0.0.1', port: 0, store, commands });
  const { port } = await server.start();
  const base = `http://127.0.0.1:${port}`;

  try {
    const readTok = store.createToken({ name: 'reader', scope: 'read' }).token;
    const liveTok = store.createToken({ name: 'operator', scope: 'live' }).token;
    const spec = buildOpenApiSpec(port);

    let checkedCount = 0;
    for (const [routePath, methods] of Object.entries(spec.paths)) {
      const concretePath = routePath.replace('{id}', 'dummy-id').replace('{index}', '0');
      for (const [methodLower, def] of Object.entries(methods)) {
        const method = methodLower.toUpperCase();
        const requiredScope = def['x-required-scope'];
        const hasBody = method === 'POST' || method === 'PUT' || method === 'PATCH';
        const body = hasBody ? {} : undefined;

        // No token -> 401 everywhere
        const noAuth = await req(base, method, concretePath, { body });
        assert.equal(noAuth.status, 401, `expected 401 without token on ${method} ${routePath}`);

        // Read token -> 403 on all live and write routes
        if (requiredScope === 'live' || requiredScope === 'write') {
          const readRes = await req(base, method, concretePath, { token: readTok, body });
          assert.equal(readRes.status, 403, `expected 403 for read token on ${method} ${routePath}`);
        }

        // Live token -> 403 on all write routes
        if (requiredScope === 'write') {
          const liveRes = await req(base, method, concretePath, { token: liveTok, body });
          assert.equal(liveRes.status, 403, `expected 403 for live token on ${method} ${routePath}`);
        }

        checkedCount += 1;
      }
    }
    assert.ok(checkedCount >= 25, `expected to check all OpenAPI routes, got ${checkedCount}`);
  } finally {
    await server.stop();
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('api-server openapi.json, every endpoint happy path + bad input, idempotent bootstrap, fake connector', async () => {
  const dir = makeTempDir();
  const songsDir = path.join(dir, 'songs-folder');
  fs.mkdirSync(songsDir, { recursive: true });
  fs.writeFileSync(path.join(songsDir, 'Folder Hymn.txt'), 'Verse 1\nFolder line one', 'utf8');

  const dbPath = path.join(dir, 'test.db');
  const store = createStore(dbPath);
  const presState = createPresentationState();
  const kjv = loadKjvBible();
  const displays = [
    { id: 1, label: 'Primary', bounds: { x: 0, y: 0, width: 1280, height: 720 }, isPrimary: true },
    { id: 2, label: 'Projector', bounds: { x: 1280, y: 0, width: 1920, height: 1080 }, isPrimary: false },
  ];
  const fakeSource = createFakeJlyccSource({
    '2026-12-27': {
      title: 'Pulled Service',
      items: [
        { type: 'song', title: 'Amazing Grace' },
        { type: 'scripture', reference: 'John 3:16' },
      ],
    },
  });
  const commands = createCommands({
    store,
    presState,
    getBible: () => kjv,
    listBibles: () => [{ id: 'kjv', name: 'KJV', shortName: 'KJV' }],
    getDisplays: () => displays,
    connectorSource: fakeSource,
    schedulesDir: dir,
    approvedSongsRoots: [dir],
  });
  const server = createApiServer({ host: '127.0.0.1', port: 0, store, commands });
  const { port } = await server.start();
  const base = `http://127.0.0.1:${port}`;
  const tok = store.createToken({ name: 'full', scope: 'write' }).token;

  try {
    // OpenAPI spec
    const specRes = await req(base, 'GET', '/openapi.json', { token: tok });
    assert.equal(specRes.status, 200);
    assert.equal(specRes.json.openapi, '3.0.3');
    const expectedPaths = Object.keys(buildOpenApiSpec(port).paths);
    for (const p of expectedPaths) {
      assert.ok(specRes.json.paths[p], `openapi.json missing path ${p}`);
    }

    // Songs CRUD + bad input + batch import
    const badSong = await req(base, 'POST', '/songs', { token: tok, body: { lyrics: 'no title' } });
    assert.equal(badSong.status, 400);
    const createdSong = await req(base, 'POST', '/songs', {
      token: tok,
      body: { title: 'API Song', author: 'Test', lyrics: 'Verse 1\nHello\n\nChorus\nWorld' },
    });
    assert.equal(createdSong.status, 201);
    const songId = createdSong.json.song.id;
    assert.equal((await req(base, 'GET', `/songs/${songId}`, { token: tok })).status, 200);
    assert.equal((await req(base, 'GET', '/songs?q=API', { token: tok })).json.songs.length, 1);
    assert.equal((await req(base, 'PUT', `/songs/${songId}`, { token: tok, body: { title: 'API Song 2', lyrics: 'Updated' } })).status, 200);
    assert.equal((await req(base, 'DELETE', `/songs/${songId}`, { token: tok })).status, 200);
    assert.equal((await req(base, 'GET', `/songs/${songId}`, { token: tok })).status, 404);

    const impBad = await req(base, 'POST', '/songs/import', { token: tok, body: {} });
    assert.equal(impBad.status, 400);
    const impOk = await req(base, 'POST', '/songs/import', {
      token: tok,
      body: { text: 'Title: Batch One\nAuthor: A\n\nLine 1\n---\nTitle: Batch Two\n\nLine 2' },
    });
    assert.equal(impOk.status, 201);
    assert.equal(impOk.json.count, 2);

    // Scripture
    const scOk = await req(base, 'GET', '/scripture?ref=John%203:16&bible=kjv', { token: tok });
    assert.equal(scOk.status, 200);
    assert.equal(scOk.json.verses.length, 1);
    assert.equal(scOk.json.slides.length, 1);
    const scBad = await req(base, 'GET', '/scripture?ref=FakeBook%2099:1', { token: tok });
    assert.equal(scBad.status, 400);

    // Schedule GET/PUT/items/reorder/save/open/delete
    const schedPut = await req(base, 'PUT', '/schedule', {
      token: tok,
      body: {
        title: 'Test Service',
        items: [
          { type: 'song', title: 'Song 1', lyrics: 'V1\nSlide A\n\nV2\nSlide B' },
          { type: 'scripture', reference: 'John 3:16', bibleId: 'kjv' },
        ],
      },
    });
    assert.equal(schedPut.status, 200);
    assert.equal(schedPut.json.schedule.items.length, 2);
    assert.equal((await req(base, 'GET', '/schedule', { token: tok })).json.schedule.title, 'Test Service');
    assert.equal((await req(base, 'POST', '/schedule/items', { token: tok, body: { type: 'bad' } })).status, 400);
    assert.equal((await req(base, 'POST', '/schedule/items', { token: tok, body: { type: 'presentation', title: 'Notes', slides: [{ label: 'S1', text: 'Hi' }] } })).status, 201);
    assert.equal((await req(base, 'POST', '/schedule/reorder', { token: tok, body: { fromIndex: 0, toIndex: 2 } })).status, 200);
    assert.equal((await req(base, 'POST', '/schedule/reorder', { token: tok, body: { fromIndex: 99, toIndex: 0 } })).status, 400);

    const schedFile = path.join(dir, 'saved.jlyw');
    assert.equal((await req(base, 'POST', '/schedule/save', { token: tok, body: { filePath: schedFile } })).status, 200);
    assert.ok(fs.existsSync(schedFile));
    assert.equal((await req(base, 'POST', '/schedule/open', { token: tok, body: { filePath: schedFile } })).status, 200);
    assert.equal((await req(base, 'POST', '/schedule/open', { token: tok, body: { filePath: path.join(dir, 'missing.jlyw') } })).status, 400);
    assert.equal((await req(base, 'DELETE', '/schedule/items/2', { token: tok })).status, 200);

    // Themes CRUD
    const themeBad = await req(base, 'POST', '/themes', { token: tok, body: { bgColor: '#000' } });
    assert.equal(themeBad.status, 400);
    const themeOk = await req(base, 'POST', '/themes', { token: tok, body: { name: 'Ocean', bgColor: '#001133' } });
    assert.equal(themeOk.status, 201);
    const themeId = themeOk.json.theme.id;
    assert.equal((await req(base, 'PUT', `/themes/${themeId}`, { token: tok, body: { name: 'Deep Ocean', bgColor: '#001144' } })).status, 200);
    assert.ok((await req(base, 'GET', '/themes', { token: tok })).json.themes.length >= 2);
    assert.equal((await req(base, 'DELETE', `/themes/${themeId}`, { token: tok })).status, 200);

    // Live controls + alert + timer + state
    assert.equal((await req(base, 'POST', '/live/goto', { token: tok, body: { itemIndex: 99 } })).status, 400);
    assert.equal((await req(base, 'POST', '/live/goto', { token: tok, body: { itemIndex: 1, slideIndex: 0 } })).status, 200);
    assert.equal((await req(base, 'POST', '/live/next', { token: tok })).status, 200);
    assert.equal((await req(base, 'POST', '/live/prev', { token: tok })).status, 200);
    assert.equal((await req(base, 'POST', '/live/nextItem', { token: tok })).status, 200);
    assert.equal((await req(base, 'POST', '/live/prevItem', { token: tok })).status, 200);
    assert.equal((await req(base, 'POST', '/live/clear', { token: tok })).json.state.clear, true);
    assert.equal((await req(base, 'POST', '/live/logo', { token: tok })).json.state.logo, true);
    assert.equal((await req(base, 'POST', '/live/black', { token: tok })).json.state.black, true);

    assert.equal((await req(base, 'POST', '/alert', { token: tok, body: { text: 'Hello Church' } })).json.alertText, 'Hello Church');
    assert.equal((await req(base, 'POST', '/alert', { token: tok, body: { text: '' } })).json.alertText, '');
    assert.equal((await req(base, 'POST', '/timer', { token: tok, body: { minutes: 5, label: 'Start' } })).json.countdown.active, true);
    assert.equal((await req(base, 'POST', '/timer', { token: tok, body: { minutes: 0 } })).json.countdown.active, false);
    assert.equal((await req(base, 'GET', '/state', { token: tok })).status, 200);

    // Settings + displays + MIDI map
    assert.equal((await req(base, 'GET', '/settings/displays', { token: tok })).json.displays.length, 2);
    assert.equal((await req(base, 'PUT', '/settings/output-display', { token: tok, body: { displayId: 2 } })).status, 200);
    assert.equal((await req(base, 'PUT', '/settings', { token: tok, body: { jlyccBaseUrl: 'https://app.jlycc.org' } })).status, 200);
    // Secret connector token is UI/IPC-only (rejected over REST PUT /settings).
    commands.updateSettings({ jlyccToken: 'secret-val' }, { allowSensitive: true });
    const settingsRead = await req(base, 'GET', '/settings', { token: tok });
    assert.equal(settingsRead.json.settings.jlyccToken, '***');

    const midiBad = await req(base, 'PUT', '/midi/map', { token: tok, body: { channel: 0, mappings: { bogus: { type: 'noteon', number: 10 } } } });
    assert.equal(midiBad.status, 400);
    const midiGet = await req(base, 'GET', '/midi/map', { token: tok });
    assert.equal(midiGet.status, 200);
    const midiPut = await req(base, 'PUT', '/midi/map', { token: tok, body: { channel: 1, mappings: { next: { type: 'noteon', number: 60, channel: 1 } } } });
    assert.equal(midiPut.status, 200);

    // Bootstrap idempotency (run twice = same state, zero second-run changes)
    const b1 = await req(base, 'POST', '/setup/bootstrap', { token: tok, body: { songsFolder: songsDir } });
    assert.equal(b1.status, 200);
    assert.equal(b1.json.songsImported, 1);
    const stateAfterB1 = {
      songCount: (await req(base, 'GET', '/songs', { token: tok })).json.songs.length,
      settings: (await req(base, 'GET', '/settings', { token: tok })).json.settings,
    };

    const b2 = await req(base, 'POST', '/setup/bootstrap', { token: tok, body: { songsFolder: songsDir } });
    assert.equal(b2.status, 200);
    assert.equal(b2.json.songsImported, 0);
    assert.equal(b2.json.songsSkipped, 1);
    assert.equal(b2.json.changes.length, 0);
    const stateAfterB2 = {
      songCount: (await req(base, 'GET', '/songs', { token: tok })).json.songs.length,
      settings: (await req(base, 'GET', '/settings', { token: tok })).json.settings,
    };
    assert.deepEqual(stateAfterB2, stateAfterB1);

    // Connector pull with fake source
    const pullOk = await req(base, 'POST', '/connectors/jlycc/pull', {
      token: tok,
      body: { date: '2026-12-27', bibleId: 'kjv', replaceSchedule: true },
    });
    assert.equal(pullOk.status, 200);
    assert.equal(pullOk.json.addedCount, 2);
    assert.equal(pullOk.json.schedule.title, 'Pulled Service');

    const pullBad = await req(base, 'POST', '/connectors/jlycc/pull', {
      token: tok,
      body: { date: 'bad-date' },
    });
    assert.equal(pullBad.status, 400);

    // Bad JSON / Content-Type
    const badJson = await req(base, 'POST', '/songs', { token: tok, body: '{not-json' });
    assert.equal(badJson.status, 400);
  } finally {
    await server.stop();
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('api-server enforces rate limit and returns 429', async () => {
  const dir = makeTempDir();
  const store = createStore(path.join(dir, 'rate.db'));
  const presState = createPresentationState();
  const commands = createCommands({ store, presState });
  const server = createApiServer({
    host: '127.0.0.1',
    port: 0,
    store,
    commands,
    rateLimitPerMinute: 3,
  });
  const { port } = await server.start();
  const base = `http://127.0.0.1:${port}`;
  const tok = store.createToken({ name: 'rl', scope: 'read' }).token;

  try {
    assert.equal((await req(base, 'GET', '/state', { token: tok })).status, 200);
    assert.equal((await req(base, 'GET', '/state', { token: tok })).status, 200);
    assert.equal((await req(base, 'GET', '/state', { token: tok })).status, 200);
    const blocked = await req(base, 'GET', '/state', { token: tok });
    assert.equal(blocked.status, 429);
    assert.ok(blocked.headers.get('retry-after'));
  } finally {
    await server.stop();
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('api-server blocks path traversal, symlinks, oversize files, unapproved songsFolder, masked pairingCode, forbidden settings, Host 421, 401 audit, and malformed URI', async () => {
  const dir = makeTempDir();
  const schedulesDir = path.join(dir, 'schedules');
  const songsRoot = path.join(dir, 'approved-songs');
  const outsideDir = path.join(dir, 'outside');
  fs.mkdirSync(schedulesDir, { recursive: true });
  fs.mkdirSync(songsRoot, { recursive: true });
  fs.mkdirSync(outsideDir, { recursive: true });

  const secretFile = path.join(outsideDir, 'secret.txt');
  fs.writeFileSync(secretFile, 'SUPER_SECRET_PASSWORD_LINE', 'utf8');

  const outsideSong = path.join(outsideDir, 'leaked.txt');
  fs.writeFileSync(outsideSong, 'PRIVATE_NOTES', 'utf8');

  const symlinkSchedule = path.join(schedulesDir, 'evil.jlyw');
  fs.symlinkSync(secretFile, symlinkSchedule);

  const symlinkSong = path.join(songsRoot, 'symlink-song.txt');
  fs.symlinkSync(secretFile, symlinkSong);

  const bigSong = path.join(songsRoot, 'huge.txt');
  fs.writeFileSync(bigSong, 'A'.repeat(300 * 1024), 'utf8');

  const validSong = path.join(songsRoot, 'Safe Song.txt');
  fs.writeFileSync(validSong, 'Verse 1\nSafe lyric line', 'utf8');

  const badJsonSchedule = path.join(schedulesDir, 'bad.jlyw');
  fs.writeFileSync(badJsonSchedule, 'TOP_SECRET_BYTES_NOT_JSON', 'utf8');

  const bigSchedule = path.join(schedulesDir, 'huge.jlyw');
  fs.writeFileSync(bigSchedule, 'X'.repeat(2 * 1024 * 1024 + 1024), 'utf8');

  const store = createStore(path.join(dir, 'sec.db'));
  const presState = createPresentationState();
  const commands = createCommands({
    store,
    presState,
    schedulesDir,
    approvedSongsRoots: [songsRoot],
  });
  const server = createApiServer({ host: '127.0.0.1', port: 0, store, commands });
  const { port } = await server.start();
  const base = `http://127.0.0.1:${port}`;
  const writeTok = store.createToken({ name: 'writer', scope: 'write' }).token;
  const readTok = store.createToken({ name: 'reader', scope: 'read' }).token;

  try {
    // Path traversal rejected on save & open
    assert.equal((await req(base, 'POST', '/schedule/save', { token: writeTok, body: { filePath: '../../etc/passwd' } })).status, 400);
    assert.equal((await req(base, 'POST', '/schedule/open', { token: writeTok, body: { filePath: '../../etc/passwd' } })).status, 400);

    // Symlink schedule rejected
    const symOpen = await req(base, 'POST', '/schedule/open', { token: writeTok, body: { filePath: symlinkSchedule } });
    assert.equal(symOpen.status, 400);
    assert.match(symOpen.json.error, /symlink/i);

    // Oversize schedule rejected
    const bigOpen = await req(base, 'POST', '/schedule/open', { token: writeTok, body: { filePath: bigSchedule } });
    assert.equal(bigOpen.status, 400);
    assert.match(bigOpen.json.error, /2 MB/i);

    // Invalid JSON schedule returns generic error (no file content leaked)
    const badJsonOpen = await req(base, 'POST', '/schedule/open', { token: writeTok, body: { filePath: badJsonSchedule } });
    assert.equal(badJsonOpen.status, 400);
    assert.equal(badJsonOpen.json.error, 'Invalid schedule file.');
    assert.ok(!badJsonOpen.json.error.includes('TOP_SECRET_BYTES'));

    // songsFolder outside approved root rejected
    const badFolder = await req(base, 'POST', '/setup/bootstrap', { token: writeTok, body: { songsFolder: outsideDir } });
    assert.equal(badFolder.status, 400);

    // Approved songsFolder skips symlink and oversize file, imports only valid song
    const goodFolder = await req(base, 'POST', '/setup/bootstrap', { token: writeTok, body: { songsFolder: songsRoot } });
    assert.equal(goodFolder.status, 200);
    assert.equal(goodFolder.json.songsImported, 1);
    const titles = (await req(base, 'GET', '/songs', { token: readTok })).json.songs.map((s) => s.title);
    assert.ok(titles.includes('Safe Song'));
    assert.ok(!titles.includes('symlink-song'));
    assert.ok(!titles.includes('huge'));

    // GET /settings masks pairingCode even for read token
    const settingsRead = await req(base, 'GET', '/settings', { token: readTok });
    assert.equal(settingsRead.status, 200);
    assert.equal(settingsRead.json.settings.pairingCode, '***');
    assert.equal(settingsRead.json.settings.pairingCodeSet, true);

    // PUT /settings rejects security-sensitive keys
    for (const key of ['apiAllowLan', 'apiEnabled', 'apiPort', 'wsEnabled', 'pairingCode', 'jlyccToken']) {
      const res = await req(base, 'PUT', '/settings', { token: writeTok, body: { [key]: key.includes('Port') ? 9999 : true } });
      assert.equal(res.status, 400, `expected 400 for forbidden settings key ${key}`);
    }

    // PUT /settings rejects non-https and non-allowlisted jlyccBaseUrl
    assert.equal((await req(base, 'PUT', '/settings', { token: writeTok, body: { jlyccBaseUrl: 'http://app.jlycc.org' } })).status, 400);
    assert.equal((await req(base, 'PUT', '/settings', { token: writeTok, body: { jlyccBaseUrl: 'https://evil.example' } })).status, 400);
    assert.equal((await req(base, 'PUT', '/settings', { token: writeTok, body: { jlyccBaseUrl: 'https://127.0.0.1:8080' } })).status, 400);

    // Malformed percent encoding returns 400, not 500
    const badUri = await new Promise((resolve, reject) => {
      const r = http.request(
        {
          hostname: '127.0.0.1',
          port,
          path: '/songs/%E0%A4%A',
          method: 'GET',
          headers: { Authorization: `Bearer ${readTok}` },
        },
        (res) => {
          res.resume();
          res.on('end', () => resolve({ status: res.statusCode }));
        }
      );
      r.on('error', reject);
      r.end();
    });
    assert.equal(badUri.status, 400);

    // Host header check returns 421 when allowLan is false
    const badHost = await new Promise((resolve, reject) => {
      const r = http.request(
        {
          hostname: '127.0.0.1',
          port,
          path: '/state',
          method: 'GET',
          headers: { Host: 'rebind.evil.example', Authorization: `Bearer ${readTok}` },
        },
        (res) => {
          res.resume();
          res.on('end', () => resolve({ status: res.statusCode }));
        }
      );
      r.on('error', reject);
      r.end();
    });
    assert.equal(badHost.status, 421);

    // Audit log records 401 with IP and path, never the raw token
    const fakeSecretToken = 'jlyw_secret_never_log_me';
    const unauth = await req(base, 'GET', '/state', { token: fakeSecretToken });
    assert.equal(unauth.status, 401);
    // Repeated 401 from same IP within 60s is coalesced into a single row
    const unauth2 = await req(base, 'GET', '/state', { token: fakeSecretToken });
    assert.equal(unauth2.status, 401);
    const audit = store.listAuditLog(50);
    const entries401 = audit.filter((a) => a.status === 401 && a.path === '/state');
    assert.equal(entries401.length, 1, 'expected repeated 401s from same IP within 60s to coalesce');
    const entry401 = entries401[0];
    assert.ok(entry401.summary.includes('127.0.0.1'), 'expected IP in 401 audit summary');
    assert.ok(!entry401.summary.includes(fakeSecretToken), 'raw token must never be logged');

    // N1: PUT /schedule MUST ignore filePath from untrusted callers
    const evilTarget = path.join(outsideDir, 'n1-escape.jlyw');
    const putSched = await req(base, 'PUT', '/schedule', {
      token: writeTok,
      body: { title: 'Injected', filePath: evilTarget, items: [] },
    });
    assert.equal(putSched.status, 200);
    assert.equal(putSched.json.schedule.filePath, '');
    assert.equal(presState.getSnapshot().schedule.filePath, '');
    // Trusted Save with no dialog path must NOT write to evilTarget
    assert.throws(() => commands.saveScheduleToPath('', { trusted: true }), /filePath is required/i);
    assert.equal(fs.existsSync(evilTarget), false);

    // REST save with absolute path inside schedulesDir succeeds and returns relative path
    const insideAbs = path.join(schedulesDir, 'inside-abs.jlyw');
    const absSave = await req(base, 'POST', '/schedule/save', {
      token: writeTok,
      body: { filePath: insideAbs },
    });
    assert.equal(absSave.status, 200);
    assert.equal(absSave.json.filePath, 'inside-abs.jlyw');
    assert.equal(path.isAbsolute(absSave.json.filePath), false);
    assert.equal(fs.existsSync(insideAbs), true);

    // Windows reserved device names rejected
    for (const reserved of ['NUL.jlyw', 'COM1.jlyw', 'CON.jlyw', 'aux.jlyw', 'lpt1.jlyw', 'prn/nested.jlyw']) {
      const r = await req(base, 'POST', '/schedule/save', {
        token: writeTok,
        body: { filePath: reserved },
      });
      assert.equal(r.status, 400, `expected 400 for reserved name ${reserved}`);
      assert.match(r.json.error, /reserved/i);
    }

    // Symlinked folder in the middle of a path rejected on save and open
    const midLinkDir = path.join(schedulesDir, 'linked-dir');
    fs.symlinkSync(outsideDir, midLinkDir);
    const midSave = await req(base, 'POST', '/schedule/save', {
      token: writeTok,
      body: { filePath: 'linked-dir/escape.jlyw' },
    });
    assert.equal(midSave.status, 400);
    assert.match(midSave.json.error, /symlink/i);
    const midOpen = await req(base, 'POST', '/schedule/open', {
      token: writeTok,
      body: { filePath: 'linked-dir/escape.jlyw' },
    });
    assert.equal(midOpen.status, 400);
    assert.match(midOpen.json.error, /symlink/i);

    // songsFolder error message accurately cites userData/songs (not Options)
    assert.match(badFolder.json.error, /userData\/songs/);
    assert.ok(!/Options/i.test(badFolder.json.error));

    // Pairing code validation requires >= 6 digits
    assert.throws(
      () => commands.updateSettings({ pairingCode: '1234' }, { allowSensitive: true }),
      /6 digits/i
    );
    assert.throws(
      () => commands.updateSettings({ pairingCode: 'abcdef' }, { allowSensitive: true }),
      /6 digits/i
    );
    const updatedCode = commands.updateSettings({ pairingCode: '654321' }, { allowSensitive: true });
    assert.equal(updatedCode.pairingCode, '654321');
  } finally {
    await server.stop();
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('REST API confines slide mediaPath and theme bgImage to userData/media or media IDs', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jlyw-api-media-'));
  const mediaDir = path.join(dir, 'media');
  const schedulesDir = path.join(dir, 'schedules');
  fs.mkdirSync(mediaDir, { recursive: true });
  fs.mkdirSync(schedulesDir, { recursive: true });
  const validFile = path.join(mediaDir, 'worship.png');
  fs.writeFileSync(validFile, 'png-bytes');
  const outsideFile = path.join(dir, 'outside.png');
  fs.writeFileSync(outsideFile, 'secret-bytes');
  fs.symlinkSync(outsideFile, path.join(mediaDir, 'symlink.png'));

  const store = createStore(path.join(dir, 'test.sqlite'));
  const mediaRecord = store.addMedia({ name: 'Worship BG', filePath: validFile, mediaType: 'image' });
  const presState = createPresentationState();
  const commands = createCommands({
    store,
    presState,
    schedulesDir,
    mediaDir,
    getFileUrl: (p) => (p ? `file://${p}` : ''),
  });
  const writeTok = store.createToken({ name: 'writer', scope: 'write' }).token;
  const server = createApiServer({ host: '127.0.0.1', port: 0, store, commands });
  const { port } = await server.start();
  const baseUrl = `http://127.0.0.1:${port}`;

  const badPaths = [
    '\\\\attacker\\share\\evil.png',
    '//attacker/share/evil.png',
    '\\\\?\\C:\\evil.png',
    'file:///etc/passwd',
    'http://evil.example/x.png',
    'https://evil.example/x.png',
    'C:\\Windows\\x.png',
    '../outside.png',
    'symlink.png',
    outsideFile,
  ];

  try {
    for (const bad of badPaths) {
      const th = await req(baseUrl, 'POST', '/themes', {
        token: writeTok,
        body: { name: 'BadTheme', bgImage: bad },
      });
      assert.equal(th.status, 400, `POST /themes should reject ${bad}`);

      const putSch = await req(baseUrl, 'PUT', '/schedule', {
        token: writeTok,
        body: {
          title: 'Bad',
          items: [{ type: 'media', title: 'M', slides: [{ label: 'S1', mediaPath: bad, mediaType: 'image' }] }],
        },
      });
      assert.equal(putSch.status, 400, `PUT /schedule should reject ${bad}`);

      const addItem = await req(baseUrl, 'POST', '/schedule/items', {
        token: writeTok,
        body: { type: 'media', title: 'M', slides: [{ label: 'S1', mediaPath: bad, mediaType: 'image' }] },
      });
      assert.equal(addItem.status, 400, `POST /schedule/items should reject ${bad}`);
    }

    // Valid relative path inside mediaDir accepted
    const okTheme = await req(baseUrl, 'POST', '/themes', {
      token: writeTok,
      body: { name: 'GoodTheme', bgImage: 'worship.png' },
    });
    assert.equal(okTheme.status, 201);
    assert.equal(okTheme.json.theme.bgImage, 'worship.png');

    // Valid media-library ID accepted
    const okItem = await req(baseUrl, 'POST', '/schedule/items', {
      token: writeTok,
      body: { type: 'media', title: 'BG', slides: [{ label: 'S1', mediaPath: mediaRecord.id, mediaType: 'image' }] },
    });
    assert.equal(okItem.status, 201);
    assert.equal(okItem.json.item.slides[0].mediaPath, mediaRecord.id);

    // Opening legacy .jlyw with absolute outside mediaPath drops it with a warning
    const legacyPath = path.join(schedulesDir, 'legacy.jlyw');
    fs.writeFileSync(
      legacyPath,
      JSON.stringify({
        format: 'jlyw',
        version: 1,
        title: 'Legacy',
        items: [
          {
            id: 'i1',
            type: 'media',
            title: 'Legacy Media',
            slides: [{ label: 'S1', text: '', mediaPath: outsideFile, mediaType: 'image' }],
          },
        ],
      })
    );
    const opened = commands.openScheduleFromPath('legacy.jlyw');
    assert.equal(opened.ok, true);
    assert.equal(opened.schedule.items[0].slides[0].mediaPath, '');
    assert.equal(opened.warnings.length, 1);
    assert.match(opened.warnings[0], /Dropped 1/i);
  } finally {
    await server.stop();
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
