'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const { pushRecentFile } = require('../src/core/recent');
const { STANDALONE_FORMAT, serializeStandaloneSchedule } = require('../src/core/schedule');
const { createStore } = require('../src/db/store');
const { createPresentationState } = require('../src/main/state');
const { createCommands } = require('../src/main/commands');

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'myworship-parity-'));
}

test('pushRecentFile deduplicates, prepends, and caps at 8', () => {
  let list = [];
  for (let i = 1; i <= 10; i += 1) {
    list = pushRecentFile(list, `/sched/s${i}.jlyw`, 8);
  }
  assert.equal(list.length, 8);
  assert.equal(list[0], '/sched/s10.jlyw');
  assert.equal(list[7], '/sched/s3.jlyw');

  // Re-opening an existing entry moves it to index 0 without duplicating
  list = pushRecentFile(list, '/sched/s5.jlyw', 8);
  assert.equal(list.length, 8);
  assert.equal(list[0], '/sched/s5.jlyw');
  assert.equal(list.filter((p) => p === '/sched/s5.jlyw').length, 1);

  // Empty values are ignored
  const unchanged = pushRecentFile(list, '   ', 8);
  assert.deepEqual(unchanged, list);
});

test('store supports song copyright, legacy migration, and collections CRUD', () => {
  const dir = makeTempDir();
  const dbPath = path.join(dir, 'test.db');

  // Create a legacy songs table WITHOUT copyright column to verify migration
  const legacyDb = new DatabaseSync(dbPath);
  legacyDb.exec(`
    CREATE TABLE songs (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      author TEXT NOT NULL DEFAULT '',
      lyrics TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );
    INSERT INTO songs (id, title, author, lyrics, updated_at)
    VALUES ('legacy-1', 'Old Hymn', 'Anon', 'Verse 1\\nHello', '2025-01-01T00:00:00.000Z');
  `);
  legacyDb.close();

  const store = createStore(dbPath);
  try {
    const legacy = store.getSong('legacy-1');
    assert.equal(legacy.title, 'Old Hymn');
    assert.equal(legacy.copyright, '');

    const saved = store.saveSong({
      title: 'Grace Song',
      author: 'J. Doe',
      copyright: 'Public Domain',
      lyrics: 'Chorus\nGrace',
    });
    assert.equal(saved.copyright, 'Public Domain');
    assert.equal(store.listSongs('public domain').length, 1);

    // Collections CRUD
    const col = store.saveCollection({
      name: 'Sunday Opener',
      kind: 'user',
      songIds: [saved.id, saved.id, legacy.id],
    });
    assert.equal(col.name, 'Sunday Opener');
    assert.deepEqual(col.songIds, [saved.id, legacy.id]); // deduplicated

    const allCols = store.listCollections();
    assert.equal(allCols.length, 1);
    assert.equal(allCols[0].id, col.id);

    const updatedCol = store.saveCollection({
      id: col.id,
      name: 'Sunday Opener v2',
      kind: 'user',
      songIds: [saved.id],
    });
    assert.equal(updatedCol.name, 'Sunday Opener v2');
    assert.deepEqual(updatedCol.songIds, [saved.id]);

    store.deleteCollection(col.id);
    assert.equal(store.listCollections().length, 0);
  } finally {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('presentationState goBack tracks live slide history and resets on new schedule', () => {
  const ps = createPresentationState({
    title: 'Service',
    items: [
      {
        id: 'i1',
        type: 'song',
        title: 'Song 1',
        slides: [{ label: 'Verse 1', text: 'A' }, { label: 'Chorus', text: 'B' }, { label: 'Verse 2', text: 'C' }],
      },
      {
        id: 'i2',
        type: 'song',
        title: 'Song 2',
        slides: [{ label: 'Verse 1', text: 'X' }, { label: 'Chorus', text: 'Y' }],
      },
    ],
  });

  assert.equal(ps.getSnapshot().canGoBack, false);
  assert.equal(ps.goBack(), false);

  ps.goLive(0, 0);
  ps.nextSlide(); // 0, 1
  ps.goLive(1, 1); // jump to item 1 slide 1
  assert.equal(ps.getSnapshot().canGoBack, true);
  assert.equal(ps.getSnapshot().liveItemIndex, 1);
  assert.equal(ps.getSnapshot().liveSlideIndex, 1);

  assert.equal(ps.handleCommand('back'), true);
  assert.equal(ps.getSnapshot().liveItemIndex, 0);
  assert.equal(ps.getSnapshot().liveSlideIndex, 1);

  assert.equal(ps.handleCommand('goBack'), true);
  assert.equal(ps.getSnapshot().liveItemIndex, 0);
  assert.equal(ps.getSnapshot().liveSlideIndex, 0);
  assert.equal(ps.getSnapshot().canGoBack, false);

  ps.goLive(0, 2);
  assert.equal(ps.getSnapshot().canGoBack, true);
  ps.setSchedule({ title: 'Empty', items: [] });
  assert.equal(ps.getSnapshot().canGoBack, false);
});

test('serializeStandaloneSchedule embeds resolved media and lists missing media', () => {
  const schedule = {
    title: 'Export Test',
    items: [
      {
        id: 'm1',
        type: 'media',
        title: 'Slide BG',
        slides: [{ label: 'IMAGE', text: '', mediaPath: 'media-abc12345', mediaType: 'image' }],
      },
      {
        id: 'm2',
        type: 'media',
        title: 'Missing BG',
        slides: [{ label: 'IMAGE', text: '', mediaPath: 'media-missing1', mediaType: 'image' }],
      },
      {
        id: 'm3',
        type: 'media',
        title: 'Too Large',
        slides: [{ label: 'VIDEO', text: '', mediaPath: 'media-large111', mediaType: 'video' }],
      },
    ],
  };

  const json = serializeStandaloneSchedule(schedule, {
    maxEmbedBytes: 10,
    resolveMedia(ref) {
      if (ref === 'media-abc12345') return { data: Buffer.from('PNG'), mimeType: 'image/png' };
      if (ref === 'media-large111') return { data: Buffer.alloc(64, 1), mimeType: 'video/mp4' };
      return null;
    },
  });

  const parsed = JSON.parse(json);
  assert.equal(parsed.format, STANDALONE_FORMAT);
  assert.equal(parsed.title, 'Export Test');
  assert.equal(parsed.embeddedMedia['media-abc12345'], `data:image/png;base64,${Buffer.from('PNG').toString('base64')}`);
  assert.deepEqual(parsed.missingMedia.sort(), ['media-large111', 'media-missing1'].sort());
});

test('commands.updateSettings persists valid layoutMode and accentColor', () => {
  const dir = makeTempDir();
  const store = createStore(path.join(dir, 's.db'));
  const ps = createPresentationState();
  const commands = createCommands({ store, presState: ps });
  try {
    const updated = commands.updateSettings({ layoutMode: 'combined', accentColor: '#10b981' });
    assert.equal(updated.layoutMode, 'combined');
    assert.equal(updated.accentColor, '#10b981');

    // Invalid values are ignored
    const afterInvalid = commands.updateSettings({ layoutMode: 'bogus', accentColor: 'not-a-hex' });
    assert.equal(afterInvalid.layoutMode, 'combined');
    assert.equal(afterInvalid.accentColor, '#10b981');
  } finally {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
