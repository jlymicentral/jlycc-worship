'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { serializeSchedule, parseSchedule } = require('../src/core/schedule');

test('schedule serialize/parse round trip preserves items and slides', () => {
  const original = {
    title: 'Sunday Morning Worship',
    items: [
      {
        id: 'item-1',
        type: 'song',
        refId: 'song-amazing-grace',
        title: 'Amazing Grace',
        subtitle: 'John Newton',
        slides: [
          { label: 'Verse 1', text: 'Amazing grace! how sweet the sound,' },
        ],
      },
      {
        id: 'item-2',
        type: 'scripture',
        refId: 'kjv:John 3:16',
        title: 'John 3:16 (KJV)',
        subtitle: 'King James Version',
        slides: [
          { label: 'John 3:16', text: 'For God so loved the world...' },
        ],
      },
    ],
  };

  const json = serializeSchedule(original);
  const parsed = parseSchedule(json);

  assert.equal(parsed.format, 'jlyw');
  assert.equal(parsed.version, 1);
  assert.equal(parsed.title, 'Sunday Morning Worship');
  assert.equal(parsed.items.length, 2);
  assert.equal(parsed.items[0].title, 'Amazing Grace');
  assert.equal(parsed.items[1].type, 'scripture');
  assert.equal(parsed.items[0].slides[0].text, 'Amazing grace! how sweet the sound,');
});

test('parseSchedule rejects invalid JSON, wrong format, or wrong version', () => {
  assert.throws(() => parseSchedule(''));
  assert.throws(() => parseSchedule('{bad json'));
  assert.throws(() => parseSchedule(JSON.stringify({ format: 'other', version: 1, items: [] })));
  assert.throws(() => parseSchedule(JSON.stringify({ format: 'jlyw', version: 99, items: [] })));
  assert.throws(() => parseSchedule(JSON.stringify({ format: 'jlyw', version: 1, items: 'nope' })));
});
