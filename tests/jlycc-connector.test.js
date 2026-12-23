'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createJlyccConnector, createFakeJlyccSource } = require('../src/connectors/jlycc-app');

test('jlycc connector returns normalized songs and scripture refs from fake source', async () => {
  const source = createFakeJlyccSource({
    '2026-12-27': {
      title: 'Sunday Worship Service',
      items: [
        { type: 'song', title: 'Amazing Grace', author: 'John Newton' },
        { type: 'scripture', reference: 'John 3:16-17' },
        { type: 'unknown', title: 'Should be skipped' },
      ],
    },
  });

  const connector = createJlyccConnector({ source });
  assert.equal(connector.isConfigured(), true);
  assert.equal(connector.isLiveWired(), false);

  const res = await connector.fetchServiceSchedule('2026-12-27');
  assert.equal(res.ok, true);
  assert.equal(res.source, 'fake-in-memory');
  assert.equal(res.title, 'Sunday Worship Service');
  assert.equal(res.items.length, 2);
  assert.equal(res.items[0].type, 'song');
  assert.equal(res.items[0].title, 'Amazing Grace');
  assert.equal(res.items[1].type, 'scripture');
  assert.equal(res.items[1].reference, 'John 3:16-17');

  const missing = await connector.fetchServiceSchedule('2026-01-01');
  assert.equal(missing.ok, false);

  const badDate = await connector.fetchServiceSchedule('not-a-date');
  assert.equal(badDate.ok, false);
});

test('jlycc connector reports unconfigured and not-wired live states clearly', async () => {
  const empty = createJlyccConnector({});
  assert.equal(empty.isConfigured(), false);
  const r1 = await empty.fetchServiceSchedule('2026-12-27');
  assert.equal(r1.ok, false);

  const liveStub = createJlyccConnector({ baseUrl: 'https://app.jlycc.org', token: 'dummy-test-token' });
  assert.equal(liveStub.isConfigured(), true);
  assert.equal(liveStub.isLiveWired(), false);
  const r2 = await liveStub.fetchServiceSchedule('2026-12-27');
  assert.equal(r2.ok, false);
  assert.equal(r2.notWired, true);
});
