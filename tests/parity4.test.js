'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');

const {
  DEFAULT_PANEL_LAYOUT,
  DEFAULT_VIEW_MODES,
  clampPanelLayout,
  getPresetLayout,
  normalizeViewModes,
  migrateDarkOnlySettings,
} = require('../src/core/layout');
const { extractSlideText } = require('../src/core/pptx');
const { createStore } = require('../src/db/store');

const ROOT = path.resolve(__dirname, '..');

function walkJs(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkJs(full, out);
    else if (entry.isFile() && entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}

test('dark-only: no light-mode UI remnants in src/', () => {
  const styles = fs.readFileSync(path.join(ROOT, 'src/renderer/styles.css'), 'utf8');
  const appJs = fs.readFileSync(path.join(ROOT, 'src/renderer/app.js'), 'utf8');
  const mainJs = fs.readFileSync(path.join(ROOT, 'src/main/main.js'), 'utf8');
  assert.equal(/body\.light\b/.test(styles), false, 'body.light must be removed from styles.css');
  assert.equal(/applyMode\b/.test(appJs), false, 'applyMode must be removed from app.js');
  assert.equal(/m-set-mode\b/.test(appJs), false, 'light/dark selector must be removed from Settings');
  assert.equal(/Switch to Light Mode/.test(mainJs), false, 'Light mode menu item must be removed');
  assert.equal(/label:\s*'Interface Color'/.test(mainJs), false, 'Interface Color menu item must be removed');
});

test('dark-only: migrateDarkOnlySettings and store ignore saved light mode', () => {
  assert.equal(migrateDarkOnlySettings({ themeMode: 'light' }).themeMode, 'dark');
  assert.equal(migrateDarkOnlySettings({ themeMode: 'unknown' }).themeMode, 'dark');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-p4-'));
  const dbPath = path.join(tmpDir, 'test.sqlite');
  const store = createStore(dbPath);
  try {
    const updated = store.updateSettings({ themeMode: 'light' });
    assert.equal(updated.themeMode, 'dark');
    assert.equal(store.getSettings().themeMode, 'dark');
  } finally {
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('splitter math: clamp to small and large windows, presets, reset', () => {
  const small = clampPanelLayout(
    { scheduleWidth: 900, previewRatio: 0.99, resourceHeight: 999, previewOutputHeight: 999, liveOutputHeight: 5 },
    { width: 800, height: 600 }
  );
  assert.ok(small.scheduleWidth <= 400);
  assert.ok(small.scheduleWidth >= 140);
  assert.ok(small.previewRatio <= 0.78);
  assert.ok(small.liveOutputHeight >= 92);
  assert.ok(small.resourceHeight <= Math.round((600 - 96) * 0.68));

  const large = clampPanelLayout(DEFAULT_PANEL_LAYOUT, { width: 2560, height: 1440 });
  assert.equal(large.scheduleWidth, DEFAULT_PANEL_LAYOUT.scheduleWidth);
  assert.equal(large.resourceHeight, DEFAULT_PANEL_LAYOUT.resourceHeight);

  const combined = getPresetLayout('combined');
  assert.equal(combined.previewRatio, 0);
  const split = getPresetLayout('split');
  assert.equal(split.scheduleWidth, DEFAULT_PANEL_LAYOUT.scheduleWidth);
});

test('view-mode normalization falls back cleanly', () => {
  const bad = normalizeViewModes({ schedule: 'invalid', preview: 'bogus', previewShowText: 'yes' });
  assert.equal(bad.schedule, DEFAULT_VIEW_MODES.schedule);
  assert.equal(bad.preview, DEFAULT_VIEW_MODES.preview);
  assert.equal(bad.previewShowText, true);

  const ok = normalizeViewModes({ schedule: 'summary', preview: 'ledger', previewShowText: false });
  assert.equal(ok.schedule, 'summary');
  assert.equal(ok.preview, 'ledger');
  assert.equal(ok.previewShowText, false);
});

test('sample presentation "Introduction" is seeded offline', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-p4-pres-'));
  const store = createStore(path.join(tmpDir, 'test.sqlite'));
  try {
    const list = store.listPresentations();
    const intro = list.find((p) => p.title === 'Introduction');
    assert.ok(intro, 'Built-in Introduction presentation should be seeded');
    assert.equal(intro.slides.length, 2);
    assert.equal(intro.slides[0].lowerThird, true);
    assert.equal(intro.slides[0].autoAdvance, true);
    assert.equal(intro.slides[0].durationSec, 5);
  } finally {
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('pure-JS pptx XML text extraction works', () => {
  const xml = '<p:sld><a:p><a:r><a:t>Hello </a:t></a:r><a:r><a:t>World &amp; Friends</a:t></a:r></a:p><a:p><a:r><a:t>Line 2</a:t></a:r></a:p></p:sld>';
  assert.equal(extractSlideText(xml), 'Hello World & Friends\nLine 2');
});

test('parity4 UI sections exist in HTML/JS and no EW watermark', () => {
  const html = fs.readFileSync(path.join(ROOT, 'src/renderer/index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(ROOT, 'src/renderer/app.js'), 'utf8');
  for (const id of [
    'splitter-sched-prev',
    'splitter-prev-live',
    'splitter-prev-out',
    'splitter-live-out',
    'splitter-resource',
    'schedule-view-menu',
    'schedule-gear-menu',
    'preview-view-menu',
    'live-view-menu',
    'btn-bin-collapse',
    'btn-media-back',
    'media-section-title',
  ]) {
    assert.ok(html.includes(`id="${id}"`), `Missing HTML id="${id}"`);
  }
  assert.ok(html.includes('Auto-Expand Items When Dragging'));
  assert.ok(html.includes('Premium Media'));
  assert.ok(appJs.includes('Song Editor -'));
  assert.ok(appJs.includes('Theme Editor -'));
  assert.ok(appJs.includes('Service Intervals'));
  assert.ok(appJs.includes('Slide Labels'));
  assert.equal(/NOT LICENSED FOR LIVE/i.test(html + appJs), false);
});

test('all JS files under src/ pass node --check', () => {
  const files = walkJs(path.join(ROOT, 'src'));
  assert.ok(files.length > 10);
  for (const f of files) {
    execFileSync(process.execPath, ['--check', f]);
  }
});
