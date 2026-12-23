'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const {
  MAX_MARKS,
  MAX_MARK_NAME,
  SEEK_LEAD_SEC,
  computeVideoKey,
  escapeHtmlText,
  sanitizeMarkName,
  validateMarkInput,
  emptyMarkData,
  addMark,
  updateMark,
  deleteMark,
  nextMark,
  prevMark,
  setLoop,
  nextTime,
  createDebouncedSeeker,
} = require('../src/core/video-marks');
const { createStore } = require('../src/db/store');
const { createPresentationState } = require('../src/main/state');
const { createCommands } = require('../src/main/commands');
const { createApiServer } = require('../src/main/api-server');
const { serializeStandaloneSchedule } = require('../src/core/schedule');
const { validateWsMessage } = require('../src/core/validate');
const { TOOLS: MCP_TOOLS } = require('../src/mcp/server');

const SAMPLE_VIDEO = '/home/rad-ubuntu/Projects/J-JLYCC/worship-reference/samples/Glorious_KidsChristmas_Pixar.mp4';

test('pure: computeVideoKey uses path+size+mtime and falls back to path', () => {
  const k1 = computeVideoKey({ filePath: '/a/b.mp4', size: 1234, mtimeMs: 9999.7 });
  assert.equal(k1, '/a/b.mp4|1234|9999');
  const k2 = computeVideoKey({ filePath: '/a/b.mp4' });
  assert.equal(k2, '/a/b.mp4');
  const k3 = computeVideoKey({ fallbackId: 'media-123' });
  assert.equal(k3, 'media-123');
});

test('pure: addMark sorts, clamps to 0..duration, and enforces 200 max', () => {
  let d = emptyMarkData();
  const r1 = addMark(d, { time: 120, name: 'Chorus' }, 100);
  assert.equal(r1.ok, true);
  assert.equal(r1.mark.time, 100); // clamped to duration
  d = r1.data;

  const r2 = addMark(d, { time: -5, name: 'Intro' }, 100);
  assert.equal(r2.ok, true);
  assert.equal(r2.mark.time, 0); // clamped to 0
  d = r2.data;

  const r3 = addMark(d, { time: 30, name: 'Verse 1' }, 100);
  assert.equal(r3.ok, true);
  d = r3.data;

  assert.deepEqual(d.marks.map((m) => m.name), ['Intro', 'Verse 1', 'Chorus']);

  // Fill up to MAX_MARKS (200)
  while (d.marks.length < MAX_MARKS) {
    const r = addMark(d, { time: d.marks.length * 0.4, name: `M${d.marks.length}` }, 100);
    assert.equal(r.ok, true);
    d = r.data;
  }
  const overflow = addMark(d, { time: 50, name: 'Too many' }, 100);
  assert.equal(overflow.ok, false);
  assert.equal(overflow.data.marks.length, MAX_MARKS);
});

test('pure: nextMark and prevMark navigate sorted marks', () => {
  const marks = [
    { id: 'm3', time: 105, name: 'Mark 3' },
    { id: 'm1', time: 18, name: 'Mark 1' },
    { id: 'm2', time: 60, name: 'Mark 2' },
  ];
  assert.equal(nextMark(marks, 0).id, 'm1');
  assert.equal(nextMark(marks, 18).id, 'm2');
  assert.equal(nextMark(marks, 60).id, 'm3');
  assert.equal(nextMark(marks, 105), null);

  assert.equal(prevMark(marks, 0), null);
  assert.equal(prevMark(marks, 18), null);
  assert.equal(prevMark(marks, 60).id, 'm1');
  assert.equal(prevMark(marks, 120).id, 'm3');
});

test('pure: nextTime handles loop off, defaults, lead time, and edges', () => {
  // Loop off -> never jump
  assert.equal(nextTime(99, 10, 50, 100, false), null);
  // Invalid duration -> null
  assert.equal(nextTime(10, 0, 50, 0, true), null);
  // Default (no marks) -> loop whole video from 0
  assert.equal(nextTime(50, null, null, 100, true), null);
  assert.equal(nextTime(100 - SEEK_LEAD_SEC, null, null, 100, true), 0);
  assert.equal(nextTime(99.99, null, null, 100, true), 0);
  // Custom start/end with slight lead
  assert.equal(nextTime(49.5, 10, 50, 100, true, 0.08), null);
  assert.equal(nextTime(49.93, 10, 50, 100, true, 0.08), 10);
  // Past end
  assert.equal(nextTime(55, 10, 50, 100, true, 0.08), 10);
  // Degenerate start >= end -> null
  assert.equal(nextTime(50, 50, 50, 100, true), null);
  assert.equal(nextTime(50, 60, 40, 100, true), null);
});

test('pure: XSS mark name escaped and length capped', () => {
  const xss = '<script>alert("xss")</script>';
  const sanitized = sanitizeMarkName(xss, 'Mark');
  assert.ok(sanitized.length <= MAX_MARK_NAME);
  const escaped = escapeHtmlText(sanitized);
  assert.ok(!escaped.includes('<script>'));
  assert.ok(escaped.includes('&lt;script&gt;'));
  assert.ok(escaped.includes('&quot;'));
});

test('pure: validateMarkInput rejects NaN, negative, >duration, huge names', () => {
  assert.equal(validateMarkInput({ time: NaN, name: 'ok' }, 100).ok, false);
  assert.equal(validateMarkInput({ time: Infinity, name: 'ok' }, 100).ok, false);
  assert.equal(validateMarkInput({ time: -1, name: 'ok' }, 100).ok, false);
  assert.equal(validateMarkInput({ time: 101, name: 'ok' }, 100).ok, false);
  assert.equal(validateMarkInput({ time: 10, name: 'x'.repeat(41) }, 100).ok, false);
  assert.equal(validateMarkInput({ time: 10, name: 'ok' }, 100).ok, true);
});

test('pure: setLoop enforces start < end and resolves mark IDs', () => {
  let d = emptyMarkData();
  const a = addMark(d, { id: 'm1', time: 18, name: 'In' }, 151.5);
  d = a.data;
  const b = addMark(d, { id: 'm2', time: 60, name: 'Out' }, 151.5);
  d = b.data;

  const bad = setLoop(d, { startId: 'm2', endId: 'm1', loopOn: true }, 151.5);
  assert.equal(bad.ok, false);

  const ok = setLoop(d, { startId: 'm1', endId: 'm2', loopOn: true, startOffset: 18 }, 151.5);
  assert.equal(ok.ok, true);
  assert.equal(ok.data.loopStart, 18);
  assert.equal(ok.data.loopEnd, 60);
  assert.equal(ok.data.loopOn, true);
  assert.equal(ok.data.startOffset, 18);

  const up = updateMark(ok.data, 'm2', { time: 75, name: 'Bridge' }, 151.5);
  assert.equal(up.ok, true);
  const del = deleteMark(up.data, 'm1');
  assert.equal(del.ok, true);
  assert.equal(del.data.marks.length, 1);
});

test('pure: IPC debounced seeker debounces 150ms and ignores clicks while pending', async () => {
  const sent = [];
  const seeker = createDebouncedSeeker((p) => sent.push(p), { debounceMs: 40, timeoutMs: 200 });

  assert.equal(seeker.requestSeek({ time: 1 }), true);
  assert.equal(seeker.requestSeek({ time: 2 }), true);
  assert.equal(seeker.requestSeek({ time: 3 }), true);

  await new Promise((r) => setTimeout(r, 70));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].time, 3);
  assert.equal(seeker.isPending(), true);

  // While pending, new seeks are ignored
  assert.equal(seeker.requestSeek({ time: 99 }), false);

  seeker.markSettled();
  assert.equal(seeker.isPending(), false);
  assert.equal(seeker.requestSeek({ time: 10 }), true);
  await new Promise((r) => setTimeout(r, 70));
  assert.equal(sent.length, 2);
  assert.equal(sent[1].time, 10);
  seeker.cancel();
});

test('store & export: SQLite persistence round trip + fallback path + standalone export', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jlyw-marks-'));
  const dbPath = path.join(tmpDir, 'test.db');
  const store = createStore(dbPath);
  try {
    const key = computeVideoKey({ filePath: '/videos/bg.mp4', size: 5000, mtimeMs: 123456 });
    const saved = store.saveVideoMarks(key, {
      filePath: '/videos/bg.mp4',
      duration: 120,
      marks: [
        { id: 'mk-1', time: 18, name: 'Verse' },
        { id: 'mk-2', time: 60, name: 'Chorus' },
      ],
      loopStart: 18,
      loopEnd: 60,
      loopOn: true,
      startOffset: 18,
    });
    assert.equal(saved.marks.length, 2);

    const loaded = store.getVideoMarks(key, '/videos/bg.mp4');
    assert.equal(loaded.loopOn, true);
    assert.equal(loaded.loopStart, 18);
    assert.equal(loaded.loopEnd, 60);
    assert.equal(loaded.marks[0].time, 18);

    // Fallback by path when mtime/size changes
    const fallback = store.getVideoMarks('/videos/bg.mp4|9999|9999', '/videos/bg.mp4');
    assert.equal(fallback.marks.length, 2);

    // Standalone export contains videoMarks
    const exportedJson = serializeStandaloneSchedule(
      {
        title: 'Marks Service',
        items: [
          {
            id: 'item-1',
            type: 'media',
            title: 'BG',
            slides: [{ label: 'BG', text: '', mediaPath: 'media-bg1', mediaType: 'video' }],
          },
        ],
      },
      {
        mediaIds: new Set(['media-bg1']),
        videoMarks: { 'media-bg1': loaded },
      }
    );
    const parsed = JSON.parse(exportedJson);
    assert.ok(parsed.videoMarks && parsed.videoMarks['media-bg1']);
    assert.equal(parsed.videoMarks['media-bg1'].marks.length, 2);
  } finally {
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('api, mcp, ws: validation rejects bad inputs and exposes jumpToMark', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jlyw-marks-api-'));
  const dbPath = path.join(tmpDir, 'test.db');
  const store = createStore(dbPath);
  const presState = createPresentationState();
  const seeks = [];
  const commands = createCommands({
    store,
    presState,
    onVideoSeek: (p) => seeks.push(p),
  });
  const writeTok = store.createToken({ name: 'test-write', scope: 'write' }).token;
  const api = createApiServer({ host: '127.0.0.1', port: 0, store, commands });
  const { port } = await api.start();
  const base = `http://127.0.0.1:${port}`;
  const req = async (method, urlPath, body, token = writeTok) => {
    const res = await fetch(`${base}${urlPath}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, data: await res.json() };
  };

  try {
    // Unauth rejected
    const unauth = await req('GET', '/marks?videoId=vid1', undefined, '');
    assert.equal(unauth.status, 401);

    // Invalid inputs rejected
    assert.equal((await req('POST', '/marks', { videoId: 'vid1', time: -2, duration: 100 })).status, 400);
    assert.equal((await req('POST', '/marks', { videoId: 'vid1', time: 'NaN', duration: 100 })).status, 400);
    assert.equal((await req('POST', '/marks', { videoId: 'vid1', time: 150, duration: 100 })).status, 400);
    assert.equal((await req('POST', '/marks', { videoId: 'vid1', time: 10, name: 'a'.repeat(50), duration: 100 })).status, 400);

    // Valid CRUD + loop + jump
    const created = await req('POST', '/marks', { videoId: 'vid1', time: 18, name: 'Intro', duration: 151.5 });
    assert.equal(created.status, 201);
    const id1 = created.data.mark.id;
    const created2 = await req('POST', '/marks', { videoId: 'vid1', time: 60, name: 'Chorus', duration: 151.5 });
    assert.equal(created2.status, 201);
    const id2 = created2.data.mark.id;

    const loopRes = await req('PUT', '/marks/loop', { videoId: 'vid1', startId: id1, endId: id2, loopOn: true, duration: 151.5 });
    assert.equal(loopRes.status, 200);
    assert.equal(loopRes.data.loopStart, 18);
    assert.equal(loopRes.data.loopEnd, 60);

    const jumpRes = await req('POST', '/marks/jump', { videoId: 'vid1', id: id1, target: 'live' });
    assert.equal(jumpRes.status, 200);
    assert.equal(seeks.length, 1);
    assert.equal(seeks[0].time, 18);

    const delRes = await req('DELETE', `/marks/${id2}?videoId=vid1`);
    assert.equal(delRes.status, 200);
    assert.equal(delRes.data.marks.length, 1);

    // MCP exposes all 5 mark tools
    const mcpNames = new Set(MCP_TOOLS.map((t) => t.name));
    for (const n of ['list_marks', 'add_mark', 'jump_to_mark', 'set_loop', 'delete_mark']) {
      assert.ok(mcpNames.has(n), `Missing MCP tool ${n}`);
    }

    // WS validates jumpToMark
    assert.equal(validateWsMessage(JSON.stringify({ cmd: 'jumpToMark', markId: id1 })).ok, true);
    assert.equal(validateWsMessage(JSON.stringify({ cmd: 'jumpToMark' })).ok, false);
  } finally {
    await api.stop();
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

const hasFfprobe = spawnSync('ffprobe', ['-version'], { stdio: 'ignore' }).status === 0;
const sampleVideoSkipReason = !fs.existsSync(SAMPLE_VIDEO)
  ? `Sample video missing: ${SAMPLE_VIDEO}`
  : !hasFfprobe
    ? 'ffprobe not installed'
    : false;

test('sample video: ffprobe duration check and 3 marks (0:18, 0:60, 1:45) round trip', { skip: sampleVideoSkipReason }, () => {
  assert.ok(fs.existsSync(SAMPLE_VIDEO), `Sample video missing: ${SAMPLE_VIDEO}`);
  const out = execFileSync('ffprobe', [
    '-v', 'error',
    '-show_entries', 'format=duration',
    '-of', 'default=noprint_wrappers=1:nokey=1',
    SAMPLE_VIDEO,
  ], { encoding: 'utf8' }).trim();
  const duration = Number(out);
  assert.ok(Number.isFinite(duration) && Math.abs(duration - 151.5) < 0.2, `Unexpected duration: ${duration}`);

  const stat = fs.statSync(SAMPLE_VIDEO);
  const key = computeVideoKey({ filePath: SAMPLE_VIDEO, size: stat.size, mtimeMs: stat.mtimeMs });
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jlyw-sample-'));
  const store = createStore(path.join(tmpDir, 'test.db'));
  try {
    let data = emptyMarkData();
    data = addMark(data, { time: 18, name: 'Mark 1' }, duration).data;
    data = addMark(data, { time: 60, name: 'Mark 2' }, duration).data;
    data = addMark(data, { time: 105, name: 'Mark 3' }, duration).data;
    data = setLoop(data, { startTime: 18, endTime: 60, loopOn: true, startOffset: 18 }, duration).data;
    store.saveVideoMarks(key, { filePath: SAMPLE_VIDEO, duration, ...data });

    const loaded = store.getVideoMarks(key, SAMPLE_VIDEO);
    assert.deepEqual(loaded.marks.map((m) => m.time), [18, 60, 105]);
    assert.equal(loaded.loopStart, 18);
    assert.equal(loaded.loopEnd, 60);
    assert.equal(loaded.loopOn, true);
  } finally {
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
