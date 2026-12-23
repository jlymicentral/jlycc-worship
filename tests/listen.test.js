'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const { BOOKS } = require('../src/core/books');
const { detectReferences } = require('../src/core/listen-detector');
const { createListenPopupController, MAX_QUEUE, MAX_TRANSCRIPT_MEMORY } = require('../src/core/listen-popup');
const {
  WHISPER_MODELS,
  validateModelUrl,
  downloadWhisperModel,
  getWhisperStatus,
  createWhisperSttEngine,
  createGoogleSttEngine,
  createFakeSttEngine,
  createCpuGuard,
} = require('../src/main/stt-engine');
const { createStore } = require('../src/db/store');
const { createPresentationState } = require('../src/main/state');
const { createCommands } = require('../src/main/commands');

// Minimal valid 66-book mock Bible with realistic chapter/verse counts for key books
function makeMockBible() {
  const books = BOOKS.map((b) => ({
    name: b.name,
    chapters: Array.from({ length: 1 }, () => ['Sample verse 1']),
  }));
  const fill = (bookName, chLengths) => {
    const idx = BOOKS.findIndex((b) => b.name === bookName);
    books[idx] = {
      name: bookName,
      chapters: chLengths.map((len, ci) =>
        Array.from({ length: len }, (_v, vi) => `${bookName} ${ci + 1}:${vi + 1} text`)
      ),
    };
  };
  fill('Genesis', [31, 25, 24]);
  fill('Psalms', Array.from({ length: 150 }, (_, i) => (i === 22 ? 6 : i === 118 ? 176 : 10)));
  fill('Proverbs', Array.from({ length: 31 }, () => 35));
  fill('Isaiah', Array.from({ length: 66 }, (_, i) => (i === 40 ? 31 : 20)));
  fill('Matthew', Array.from({ length: 28 }, (_, i) => (i === 27 ? 20 : 40)));
  fill('Mark', Array.from({ length: 16 }, () => 30));
  fill('Luke', Array.from({ length: 24 }, () => 35));
  fill('John', Array.from({ length: 21 }, (_, i) => (i === 2 ? 36 : i === 13 ? 31 : 25)));
  fill('Acts', Array.from({ length: 28 }, () => 30));
  fill('Romans', Array.from({ length: 16 }, (_, i) => (i === 7 ? 39 : i === 11 ? 21 : 25)));
  fill('1 Corinthians', Array.from({ length: 16 }, (_, i) => (i === 12 ? 13 : 20)));
  fill('2 Corinthians', Array.from({ length: 13 }, () => 18));
  fill('Ephesians', Array.from({ length: 6 }, () => 24));
  fill('Philippians', Array.from({ length: 4 }, () => 23));
  fill('Hebrews', Array.from({ length: 13 }, () => 25));
  fill('James', Array.from({ length: 5 }, () => 20));
  fill('1 Peter', Array.from({ length: 5 }, () => 20));
  fill('1 John', Array.from({ length: 5 }, () => 21));
  fill('Revelation', Array.from({ length: 22 }, () => 21));
  return { id: 'kjv', name: 'Mock KJV', shortName: 'KJV', language: 'en', books };
}

const MOCK_BIBLE = makeMockBible();

test('detector matrix: >=45 English, Tagalog, Taglish, spoken numbers, ranges, and false positives', () => {
  const positives = [
    ['turn to Romans chapter 8 verse 28', 'Romans 8:28'],
    ['turn to Romans chapter eight verse twenty eight', 'Romans 8:28'],
    ['Romans 8:28', 'Romans 8:28'],
    ['open to John 3:16', 'John 3:16'],
    ['John chapter three verse sixteen', 'John 3:16'],
    ['John three sixteen', 'John 3:16'],
    ['John 3:16-18', 'John 3:16-18'],
    ['John chapter 3 verses 16 to 18', 'John 3:16-18'],
    ['John 3:16 through 18', 'John 3:16-18'],
    ['buksan natin ang Juan kabanata 3 talata 16', 'John 3:16'],
    ['buksan natin ang Juan kabanata tatlo talata labing anim', 'John 3:16'],
    ['tayo ay pumunta sa Roma 8:28', 'Romans 8:28'],
    ['Roma kabanata 8 talata 28', 'Romans 8:28'],
    ['Roma chapter 12 verses 1 to 2', 'Romans 12:1-2'],
    ['turn to Psalms chapter 23 verses 1 to 6', 'Psalms 23:1-6'],
    ['turn to Psalm 23', 'Psalms 23'],
    ['Awit 23:1-6', 'Psalms 23:1-6'],
    ['Mga Awit kabanata 23 talata 1 hanggang 6', 'Psalms 23:1-6'],
    ['Psalms one hundred nineteen verse 105', 'Psalms 119:105'],
    ['Awit isang daan at labinsiyam talata 105', 'Psalms 119:105'],
    ['turn to Genesis 1:1', 'Genesis 1:1'],
    ['Genesis kabanata isa talata isa', 'Genesis 1:1'],
    ['First Corinthians chapter 13 verse 4', '1 Corinthians 13:4'],
    ['1st Cor 13:4-7', '1 Corinthians 13:4-7'],
    ['1 Corinto 13:4', '1 Corinthians 13:4'],
    ['Unang Corinto kabanata 13 talata 4 hanggang 7', '1 Corinthians 13:4-7'],
    ['Second Corinthians 5:17', '2 Corinthians 5:17'],
    ['2 Corinto 5:17', '2 Corinthians 5:17'],
    ['turn to Matthew 28:19-20', 'Matthew 28:19-20'],
    ['Mateo kabanata 28 talata 19', 'Matthew 28:19'],
    ['Marcos 16:15', 'Mark 16:15'],
    ['Lucas 10:27', 'Luke 10:27'],
    ['Mga Gawa 1:8', 'Acts 1:8'],
    ['Efeso 2:8-9', 'Ephesians 2:8-9'],
    ['Filipos 4:13', 'Philippians 4:13'],
    ['Santiago 1:5', 'James 1:5'],
    ['1 Pedro 5:7', '1 Peter 5:7'],
    ['1 Juan 1:9', '1 John 1:9'],
    ['Pahayag 21:4', 'Revelation 21:4'],
    ['open your bibles to Isaiah 41:10', 'Isaiah 41:10'],
    ['basahin natin ang Kawikaan 3:5-6', 'Proverbs 3:5-6'],
    ['let us read Hebrews 11:1', 'Hebrews 11:1'],
    ['pumunta tayo sa Roma 8 28', 'Romans 8:28'],
    ['John chapter 14 verse 6', 'John 14:6'],
    ['Juan 3:16', 'John 3:16'],
  ];

  for (const [phrase, expectedRef] of positives) {
    const res = detectReferences(phrase, { bible: MOCK_BIBLE, threshold: 0.65, language: 'both' });
    assert.equal(res.detected, true, `Expected detection for: "${phrase}"`);
    assert.equal(res.top.reference, expectedRef, `Wrong ref for "${phrase}": got "${res.top.reference}"`);
    assert.ok(res.top.previewText.length > 0, `Missing preview text for "${phrase}"`);
  }

  const falsePositives = [
    'John said three things yesterday',
    'Mark my words carefully',
    'Acts of kindness matter every day',
    'Job well done everyone',
    'Good morning church welcome home',
    'Grace is free for everyone today',
    'We love singing together as one family',
    'Thank you Lord for this beautiful Sunday',
  ];

  for (const phrase of falsePositives) {
    const res = detectReferences(phrase, { bible: MOCK_BIBLE, threshold: 0.65, language: 'both' });
    assert.equal(res.detected, false, `False positive triggered for: "${phrase}" -> ${res.top && res.top.reference}`);
  }
});

test('detector validates against installed Bible and drops out-of-range chapter/verse', () => {
  assert.equal(detectReferences('John 99:1', { bible: MOCK_BIBLE }).detected, false);
  assert.equal(detectReferences('Romans 8:99', { bible: MOCK_BIBLE }).detected, false);
  assert.equal(detectReferences('Genesis 1:99', { bible: MOCK_BIBLE }).detected, false);
  assert.equal(detectReferences('John 3:16-99', { bible: MOCK_BIBLE }).detected, false);
});

test('detector returns ranked alternatives for ambiguous spoken verses', () => {
  const res = detectReferences('turn to Romans chapter 8 verse 28', { bible: MOCK_BIBLE });
  assert.equal(res.detected, true);
  assert.equal(res.top.reference, 'Romans 8:28');
  assert.ok(Array.isArray(res.top.alternatives) && res.top.alternatives.length >= 1);
  const altRefs = res.top.alternatives.map((a) => a.reference);
  assert.ok(altRefs.includes('Romans 8:2'), `Expected Romans 8:2 alt, got ${altRefs.join(', ')}`);
});

test('popup state machine: dedupe 60s, max 3 newest first, edit, alt, timeout, and NEVER auto-displays', () => {
  let clock = 1000;
  const previewCalls = [];
  const liveCalls = [];
  const popup = createListenPopupController({
    timeoutSec: 20,
    dedupeWindowMs: 60000,
    now: () => clock,
    onPreview: (d) => previewCalls.push(d),
    onLive: (d) => liveCalls.push(d),
  });

  const det1 = detectReferences('turn to Romans 8:28', { bible: MOCK_BIBLE }).top;
  const det2 = detectReferences('John 3:16', { bible: MOCK_BIBLE }).top;
  const det3 = detectReferences('Awit 23:1-6', { bible: MOCK_BIBLE }).top;
  const det4 = detectReferences('Filipos 4:13', { bible: MOCK_BIBLE }).top;

  // Enqueue first
  assert.equal(popup.enqueue(det1, { bibleId: 'kjv', transcript: 'turn to Romans 8:28' }).enqueued, true);
  // Dedupe within 60s
  clock += 30000;
  assert.equal(popup.enqueue(det1, { bibleId: 'kjv' }).enqueued, false);
  // Still nothing auto-displayed!
  assert.equal(previewCalls.length, 0);
  assert.equal(liveCalls.length, 0);

  // Queue cap max 3, newest first
  clock += 1000;
  popup.enqueue(det2, { bibleId: 'kjv' });
  clock += 1000;
  popup.enqueue(det3, { bibleId: 'kjv' });
  clock += 1000;
  popup.enqueue(det4, { bibleId: 'kjv' });

  const st = popup.getState();
  assert.equal(st.pendingCount, MAX_QUEUE);
  assert.equal(st.alwaysAsk, true);
  assert.equal(st.active.draft.reference, 'Philippians 4:13'); // newest first

  // Edit active item
  popup.editDraft(st.active.id, { chapter: 4, startVerse: 6, endVerse: 7 }, MOCK_BIBLE);
  assert.equal(popup.getActive().draft.reference, 'Philippians 4:6-7');

  // Confirm Preview (explicit click)
  const prevRes = popup.confirmPreview(popup.getActive().id);
  assert.equal(prevRes.ok, true);
  assert.equal(previewCalls.length, 1);
  assert.equal(liveCalls.length, 0);
  assert.equal(previewCalls[0].reference, 'Philippians 4:6-7');

  // Confirm Live (explicit separate click)
  const liveRes = popup.confirmLive(popup.getActive().id);
  assert.equal(liveRes.ok, true);
  assert.equal(liveCalls.length, 1);
  assert.equal(liveCalls[0].reference, 'Psalms 23:1-6');

  // Auto-dismiss after timeout (20s)
  clock += 21000;
  assert.equal(popup.getActive(), null);

  // After 60s dedupe expires, Romans 8:28 can be enqueued again
  clock += 61000;
  assert.equal(popup.enqueue(det1, { bibleId: 'kjv' }).enqueued, true);
  assert.equal(popup.dismiss(popup.getActive().id).ok, true);

  // Transcript ring buffer capped at 20 lines
  for (let i = 1; i <= 25; i += 1) popup.recordTranscript(`line ${i}`);
  assert.equal(popup.getState().transcripts.length, MAX_TRANSCRIPT_MEMORY);
  assert.equal(popup.getState().transcripts[0].text, 'line 6');
});

test('selectAlternative swaps draft with chosen alternative', () => {
  const popup = createListenPopupController();
  const det = detectReferences('turn to Romans chapter 8 verse 28', { bible: MOCK_BIBLE }).top;
  popup.enqueue(det, { bibleId: 'kjv' });
  const id = popup.getActive().id;
  const altRef = popup.getActive().alternatives[0].reference;
  popup.selectAlternative(id, 0, MOCK_BIBLE);
  assert.equal(popup.getActive().draft.reference, altRef);
});

test('STT engine interface: fake STT, whisper unavailable guard, Google STT mock, and CPU guard', async () => {
  // Fake STT streams transcripts into detector without mic/network
  const fake = createFakeSttEngine();
  const stream = new EventEmitter();
  const heard = [];
  const started = await fake.start(stream, (text) => heard.push(text));
  assert.equal(started.ok, true);
  stream.emit('data', 'turn to John 3:16');
  fake.emit('Awit 23:1');
  assert.deepEqual(heard, ['turn to John 3:16', 'Awit 23:1']);
  fake.stop();
  assert.equal(fake.status().running, false);

  // Whisper engine reports clear unavailable message when binary/model missing
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jlyw-whisper-test-'));
  try {
    const ws = getWhisperStatus({ userDataDir: tmpDir, modelId: 'base', binaryPath: '/nonexistent/whisper' });
    assert.equal(ws.available, false);
    assert.match(ws.message, /whisper/i);
    const whisper = createWhisperSttEngine({ userDataDir: tmpDir, modelId: 'base', binaryPath: '/nonexistent/whisper' });
    const wr = await whisper.start(null, () => {});
    assert.equal(wr.ok, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // Google STT uses aiClient token and refuses when disconnected
  const disconnectedGoogle = createGoogleSttEngine({
    aiClient: { getStatus: () => ({ connected: false }) },
  });
  assert.equal((await disconnectedGoogle.start(null, () => {})).ok, false);

  const mockGoogle = createGoogleSttEngine({
    aiClient: {
      getStatus: () => ({ connected: true }),
      getAccessToken: async () => 'fake-token',
    },
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({ results: [{ alternatives: [{ transcript: 'Roma 8:28' }] }] }),
    }),
  });
  const gTexts = [];
  assert.equal((await mockGoogle.start(null, (t) => gTexts.push(t))).ok, true);
  const gRes = await mockGoogle.transcribeChunk(Buffer.from('pcm-audio'));
  assert.equal(gRes.ok, true);
  assert.equal(gRes.text, 'Roma 8:28');
  assert.deepEqual(gTexts, ['Roma 8:28']);

  // CPU guard trips after 3 consecutive high samples during live output
  let trippedCount = 0;
  const guard = createCpuGuard({ highThreshold: 0.5, consecutiveHits: 3, onHighCpu: () => { trippedCount += 1; } });
  const cpus = os.cpus().length;
  guard.sample({ isLiveOutputRunning: true, cpuUsage: { user: 0, system: 0 }, nowMs: 0 });
  guard.sample({ isLiveOutputRunning: true, cpuUsage: { user: 900_000 * cpus, system: 0 }, nowMs: 1000 });
  guard.sample({ isLiveOutputRunning: true, cpuUsage: { user: 1_800_000 * cpus, system: 0 }, nowMs: 2000 });
  const final = guard.sample({ isLiveOutputRunning: true, cpuUsage: { user: 2_700_000 * cpus, system: 0 }, nowMs: 3000 });
  assert.equal(final.tripped, true);
  assert.equal(trippedCount, 1);
});

test('security: model download requires HTTPS and verifies SHA256; alwaysAsk cannot be disabled', async () => {
  assert.equal(validateModelUrl('http://example.com/model.bin').ok, false);
  assert.equal(validateModelUrl('https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin').ok, true);
  assert.ok(WHISPER_MODELS.every((m) => m.url.startsWith('https://') && /^[0-9a-f]{64}$/.test(m.sha256)));

  // Simulate bad SHA256 -> file deleted and error returned
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jlyw-dl-test-'));
  try {
    const res = await downloadWhisperModel(tmpDir, 'tiny', {
      requestImpl: (_url, cb) => {
        const resStream = new EventEmitter();
        resStream.statusCode = 200;
        resStream.headers = { 'content-length': '5' };
        resStream.pipe = (dest) => {
          const data = Buffer.from('wrong');
          resStream.emit('data', data);
          dest.end(data);
        };
        process.nextTick(() => cb(resStream));
        return new EventEmitter();
      },
    });
    assert.equal(res.ok, false);
    assert.match(res.error, /SHA256 mismatch/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // commands.updateSettings always forces listenSettings.alwaysAsk = true
  const dbPath = path.join(os.tmpdir(), `jlyw-listen-cfg-${crypto.randomUUID()}.db`);
  const store = createStore(dbPath);
  try {
    const commands = createCommands({
      store,
      presState: createPresentationState(),
      getBible: () => MOCK_BIBLE,
      listBibles: () => [{ id: 'kjv', name: 'Mock KJV' }],
    });
    const updated = commands.updateSettings({
      listenSettings: {
        engine: 'whisper',
        model: 'tiny',
        confidenceThreshold: 0.99, // clamped to 0.95
        popupTimeoutSec: 2, // clamped to 5
        language: 'tl',
        alwaysAsk: false, // MUST be forced true
        saveTranscriptLog: false,
      },
    }, { allowSensitive: true });
    assert.equal(updated.listenSettings.alwaysAsk, true);
    assert.equal(updated.listenSettings.confidenceThreshold, 0.95);
    assert.equal(updated.listenSettings.popupTimeoutSec, 5);
    assert.equal(updated.listenSettings.language, 'tl');
  } finally {
    store.close();
    try { fs.unlinkSync(dbPath); } catch {}
  }

  // Renderer popup escapes dynamic text with escapeHtml
  const appJs = fs.readFileSync(path.join(__dirname, '../src/renderer/app.js'), 'utf8');
  assert.ok(appJs.includes('escapeHtml(item.heard'));
  assert.ok(appJs.includes('escapeHtml(d.previewText'));
  assert.ok(appJs.includes('escapeHtml(a.reference'));
});
