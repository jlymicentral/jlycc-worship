'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createStore } = require('../src/db/store');

test('store defaults wsPort to 8780 and persists songs, themes, and presentations', () => {
  const dbPath = path.join(os.tmpdir(), `my-worship-test-${Date.now()}-${Math.random()}.db`);
  const store = createStore(dbPath);
  try {
    const settings = store.getSettings();
    assert.equal(settings.wsPort, 8780);
    assert.equal(settings.wsEnabled, false);
    assert.match(settings.pairingCode, /^\d{6}$/);

    const saved = store.saveSong({
      title: 'Test Hymn',
      author: 'Anon',
      lyrics: 'Verse 1\nLine A',
    });
    assert.equal(saved.title, 'Test Hymn');
    assert.equal(store.listSongs('test hymn').length, 1);

    const theme = store.saveTheme({
      name: 'Sunset',
      bgColor: '#331100',
      fontColor: '#ffffff',
      fontSize: 60,
      textShadow: true,
      align: 'center',
    });
    assert.equal(theme.name, 'Sunset');

    const pres = store.savePresentation({
      title: 'Announcements',
      slides: [{ label: 'Welcome', text: 'Welcome to JLYCC!' }],
    });
    assert.equal(pres.title, 'Announcements');
    const allPres = store.listPresentations();
    assert.ok(allPres.some((p) => p.title === 'Announcements'));
    assert.ok(allPres.length >= 1);

    // Audit log retention caps at 5000 rows
    const { DatabaseSync } = require('node:sqlite');
    for (let i = 0; i < 5005; i += 1) {
      store.logAudit({ method: 'GET', path: '/state', status: 401, summary: `row-${i}` });
    }
    const rawDb = new DatabaseSync(dbPath);
    try {
      const count = rawDb.prepare('SELECT COUNT(*) AS c FROM audit_log').get().c;
      assert.equal(count, 5000);
    } finally {
      rawDb.close();
    }
    const latest = store.listAuditLog(1);
    assert.equal(latest[0].summary, 'row-5004');
  } finally {
    store.close();
    for (const suffix of ['', '-wal', '-shm']) {
      try {
        if (fs.existsSync(dbPath + suffix)) fs.unlinkSync(dbPath + suffix);
      } catch {
        // ignore cleanup error
      }
    }
  }
});
