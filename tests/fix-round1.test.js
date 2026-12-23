'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createPresentationState } = require('../src/main/state');

const ROOT = path.resolve(__dirname, '..');

function collectJsFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectJsFiles(full));
    else if (entry.isFile() && entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}

test('all src/renderer/*.js and src/main/**/*.js pass node --check', () => {
  const files = [
    ...collectJsFiles(path.join(ROOT, 'src', 'renderer')),
    ...collectJsFiles(path.join(ROOT, 'src', 'main')),
  ];
  assert.ok(files.length > 5, 'expected JS files in renderer and main');
  for (const file of files) {
    const res = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
    assert.equal(res.status, 0, `node --check failed for ${path.relative(ROOT, file)}:\n${res.stderr}`);
  }
});

test('renderer never reads service-account JSON or sends jsonText/filePath, escapes single quotes', () => {
  const appJs = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'app.js'), 'utf8');
  assert.equal(appJs.includes('file.text()'), false);
  assert.equal(appJs.includes('jsonText'), false);
  assert.equal(appJs.includes('ai-file-input'), false);
  assert.ok(appJs.includes(".replace(/'/g, '&#39;')"));
});

test('main IPC handlers reject arbitrary ai:connect payloads and non-recent schedule:open paths', () => {
  const mainJs = fs.readFileSync(path.join(ROOT, 'src', 'main', 'main.js'), 'utf8');
  assert.match(mainJs, /'jsonText' in opts \|\| 'filePath' in opts/);
  assert.match(mainJs, /isAllowedRecentSchedule\(fp, store\.getSettings\(\)\.recentFiles\)/);
  assert.match(mainJs, /sandbox:\s*true/);
  assert.match(mainJs, /will-navigate/);
  assert.match(mainJs, /setWindowOpenHandler/);
  assert.match(mainJs, /output-preload\.js/);

  const outPreload = fs.readFileSync(path.join(ROOT, 'src', 'main', 'output-preload.js'), 'utf8');
  assert.ok(outPreload.includes('getBootstrap'));
  assert.ok(outPreload.includes('onState'));
  assert.equal(outPreload.includes('aiConnect'), false);
  assert.equal(outPreload.includes('updateSettings'), false);
});

test('liveHistory tracks itemId across reorder and delete', () => {
  const ps = createPresentationState({
    title: 'History Test',
    items: [
      { id: 'item-a', title: 'Song A', slides: [{ label: 'V1', text: 'A1' }] },
      { id: 'item-b', title: 'Song B', slides: [{ label: 'V1', text: 'B1' }] },
      { id: 'item-c', title: 'Song C', slides: [{ label: 'V1', text: 'C1' }] },
    ],
  });

  ps.goLive(0, 0); // item-a
  ps.goLive(1, 0); // item-b (history: item-a)
  ps.goLive(2, 0); // item-c (history: item-a, item-b)

  // Move item-a (0) to end (2): order is now [item-b, item-c, item-a]
  ps.moveScheduleItem(0, 2);
  // Remove item-b (now at index 0): order is now [item-c, item-a]
  ps.removeScheduleItem(0);

  // goBack should skip removed item-b and return to item-a (now at index 1)
  assert.equal(ps.goBack(), true);
  const snap = ps.getSnapshot();
  assert.equal(snap.liveItem.id, 'item-a');
  assert.equal(snap.liveItemIndex, 1);
});
