'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { DEFAULT_THEMES } = require('../src/core/defaults');
const { validateTheme, validatePresentation } = require('../src/core/validate');
const { createStore } = require('../src/db/store');

const ROOT = path.resolve(__dirname, '..');

test('ships 37 original generated-gradient themes with unique IDs', () => {
  assert.equal(DEFAULT_THEMES.length, 37);
  const ids = new Set(DEFAULT_THEMES.map((t) => t.id));
  assert.equal(ids.size, 37);
  assert.ok(ids.has('classic-dark'));
  assert.ok(ids.has('royal-blue'));
  assert.ok(ids.has('warm-sanctuary'));
  assert.ok(ids.has('clean-light'));
  const gradientCount = DEFAULT_THEMES.filter((t) => t.bgGradient).length;
  assert.ok(gradientCount >= 30, `expected >= 30 gradient themes, got ${gradientCount}`);
});

test('no EasyWorship branding or watermark text in src/', () => {
  const walk = (dir) => {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walk(full));
      else if (/\.(js|html|css|json)$/.test(entry.name)) out.push(full);
    }
    return out;
  };
  for (const file of walk(path.join(ROOT, 'src'))) {
    const text = fs.readFileSync(file, 'utf8');
    assert.ok(!/easyworship/i.test(text), `Found EasyWorship branding in ${file}`);
  }
});

test('validateTheme handles gradient, category, verticalAlign, and padding', () => {
  const ok = validateTheme({
    name: 'Test Grad',
    category: 'scripture',
    bgColor: '#000000',
    bgGradient: 'linear-gradient(135deg, #0f172a 0%, #1d4ed8 100%)',
    fontSize: 48,
    fontColor: '#ffffff',
    textShadow: true,
    align: 'center',
    verticalAlign: 'bottom',
    padding: 32,
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.value.category, 'scripture');
  assert.equal(ok.value.verticalAlign, 'bottom');
  assert.equal(ok.value.padding, 32);
  assert.ok(ok.value.bgGradient.startsWith('linear-gradient('));

  const badGrad = validateTheme({
    name: 'Bad Grad',
    bgGradient: 'url(javascript:alert(1))',
  });
  assert.equal(badGrad.ok, true);
  assert.equal(badGrad.value.bgGradient, '');
});

test('validatePresentation preserves durationSec, autoAdvance, mediaPath, mediaType, bgColor', () => {
  const res = validatePresentation({
    title: 'Welcome',
    slides: [
      { label: 'Intro', text: 'Hello', durationSec: 7, autoAdvance: true, mediaPath: 'media-abc12345', mediaType: 'image', bgColor: '#112233' },
    ],
  });
  assert.equal(res.ok, true);
  assert.equal(res.value.slides[0].durationSec, 7);
  assert.equal(res.value.slides[0].autoAdvance, true);
  assert.equal(res.value.slides[0].mediaPath, 'media-abc12345');
  assert.equal(res.value.slides[0].mediaType, 'image');
  assert.equal(res.value.slides[0].bgColor, '#112233');
});

test('store seeds all 37 themes and supports audio media type', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'myworship-p3-'));
  const store = createStore(path.join(dir, 'test.db'));
  try {
    assert.equal(store.listThemes().length, 37);
    const audio = store.addMedia({ name: 'Prelude', filePath: '/tmp/prelude.mp3', mediaType: 'audio' });
    assert.equal(audio.mediaType, 'audio');
    assert.equal(store.listMedia().length, 1);
  } finally {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('index.html contains all 5 EW tabs, toolbar controls, and output strips', () => {
  const html = fs.readFileSync(path.join(ROOT, 'src/renderer/index.html'), 'utf8');
  for (const id of [
    'btn-tb-new', 'btn-tb-open', 'btn-tb-save', 'btn-api-open', 'btn-ws-open',
    'btn-go-live', 'btn-alerts-dropdown', 'btn-logo', 'btn-black', 'btn-clear', 'btn-output-toggle',
    'btn-go-back', 'tab-songs', 'tab-scriptures', 'tab-media', 'tab-presentations', 'tab-themes',
    'preview-pres-nav', 'pres-seek', 'btn-pres-play',
  ]) {
    assert.ok(html.includes(`id="${id}"`), `Missing #${id} in index.html`);
  }
});
