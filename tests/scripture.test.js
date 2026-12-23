'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseReference, formatReference, lookupVerses, normalizeBibleJson } = require('../src/core/scripture');

const KJV_PATH = path.join(__dirname, '..', 'assets', 'bibles', 'kjv.json');
const ADB_PATH = path.join(__dirname, '..', 'assets', 'bibles', 'adb1905.json');

test('parseReference handles English names, abbreviations, and ranges', () => {
  const r1 = parseReference('John 3:16');
  assert.equal(r1.ok, true);
  assert.equal(r1.book, 'John');
  assert.equal(r1.chapter, 3);
  assert.equal(r1.startVerse, 16);
  assert.equal(r1.endVerse, 16);
  assert.equal(formatReference(r1), 'John 3:16');

  const r2 = parseReference('Jn 3:16-18');
  assert.equal(r2.ok, true);
  assert.equal(r2.book, 'John');
  assert.equal(r2.startVerse, 16);
  assert.equal(r2.endVerse, 18);
  assert.equal(formatReference(r2), 'John 3:16-18');

  const r3 = parseReference('1 Cor 13:4-7');
  assert.equal(r3.ok, true);
  assert.equal(r3.book, '1 Corinthians');
  assert.equal(r3.chapter, 13);
  assert.equal(r3.startVerse, 4);
  assert.equal(r3.endVerse, 7);
});

test('parseReference handles Tagalog book names and whole chapters', () => {
  const r1 = parseReference('Juan 3:16');
  assert.equal(r1.ok, true);
  assert.equal(r1.book, 'John');
  assert.equal(r1.chapter, 3);
  assert.equal(r1.startVerse, 16);

  const r2 = parseReference('Awit 23');
  assert.equal(r2.ok, true);
  assert.equal(r2.book, 'Psalms');
  assert.equal(r2.chapter, 23);
  assert.equal(r2.endVerse, null);
  assert.equal(formatReference(r2), 'Psalms 23');

  const r3 = parseReference('1 Taga-Corinto 13:4-7');
  assert.equal(r3.ok, true);
  assert.equal(r3.book, '1 Corinthians');
});

test('parseReference rejects invalid references and reversed ranges', () => {
  assert.equal(parseReference('').ok, false);
  assert.equal(parseReference('NotAReference').ok, false);
  assert.equal(parseReference('Hezekiah 1:1').ok, false);
  assert.equal(parseReference('John 3:18-16').ok, false);
  assert.equal(parseReference('John 0:1').ok, false);
});

test('lookupVerses returns real verses from bundled KJV and ADB 1905', () => {
  const kjv = normalizeBibleJson(JSON.parse(fs.readFileSync(KJV_PATH, 'utf8')), { id: 'kjv', shortName: 'KJV' });
  const kjvRef = parseReference('John 3:16');
  const kjvRes = lookupVerses(kjv, kjvRef);
  assert.equal(kjvRes.ok, true);
  assert.equal(kjvRes.verses.length, 1);
  assert.match(kjvRes.verses[0].text, /For God so loved the world/i);

  const adb = normalizeBibleJson(JSON.parse(fs.readFileSync(ADB_PATH, 'utf8')), { id: 'adb1905', shortName: 'ADB' });
  const adbRef = parseReference('Juan 3:16-17');
  const adbRes = lookupVerses(adb, adbRef);
  assert.equal(adbRes.ok, true);
  assert.equal(adbRes.verses.length, 2);
  assert.ok(adbRes.verses[0].text.length > 10);
});
