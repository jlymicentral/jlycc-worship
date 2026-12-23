'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { validateMediaPath, validateTheme } = require('../src/core/validate');
const { parseSchedule, normalizeScheduleItem } = require('../src/core/schedule');

function makeMediaFixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jlyw-media-test-'));
  const mediaDir = path.join(dir, 'media');
  fs.mkdirSync(mediaDir, { recursive: true });
  const validFile = path.join(mediaDir, 'bg.png');
  fs.writeFileSync(validFile, 'fake-png');
  const outsideFile = path.join(dir, 'secret.png');
  fs.writeFileSync(outsideFile, 'secret');
  const symlinkPath = path.join(mediaDir, 'link.png');
  fs.symlinkSync(outsideFile, symlinkPath);
  return { dir, mediaDir, validFile, outsideFile, symlinkPath };
}

const REJECTED_PATHS = [
  ['UNC backslash', '\\\\attacker\\share\\evil.png'],
  ['UNC forward slash', '//attacker/share/evil.png'],
  ['extended-length device path', '\\\\?\\C:\\Windows\\System32\\evil.png'],
  ['file URL', 'file:///etc/passwd'],
  ['http URL', 'http://evil.example/bg.png'],
  ['https URL', 'https://evil.example/bg.png'],
  ['Windows drive backslash', 'C:\\Users\\victim\\photo.png'],
  ['Windows drive forward slash', 'C:/Users/victim/photo.png'],
  ['dot-dot traversal', '../secret.png'],
  ['nested dot-dot traversal', 'sub/../../secret.png'],
];

test('validateMediaPath rejects UNC, device, URL, drive-absolute, traversal, outside, and symlink paths', () => {
  const { dir, mediaDir, outsideFile, symlinkPath } = makeMediaFixture();
  try {
    for (const [label, sample] of REJECTED_PATHS) {
      const res = validateMediaPath(sample, { mediaDir, allowMissing: false });
      assert.equal(res.ok, false, `expected rejection for ${label}: ${sample}`);

      const resNoDir = validateMediaPath(sample);
      assert.equal(resNoDir.ok, false, `expected rejection (no mediaDir) for ${label}: ${sample}`);
    }

    assert.equal(validateMediaPath(outsideFile, { mediaDir, allowMissing: false }).ok, false);
    assert.equal(validateMediaPath(symlinkPath, { mediaDir, allowMissing: false }).ok, false);
    assert.equal(validateMediaPath('link.png', { mediaDir, allowMissing: false }).ok, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('validateMediaPath accepts file inside userData/media and valid media-library ID', () => {
  const { dir, mediaDir, validFile } = makeMediaFixture();
  try {
    const mediaIds = new Set(['media-abc123']);

    const relOk = validateMediaPath('bg.png', { mediaDir, mediaIds, allowMissing: false });
    assert.equal(relOk.ok, true);
    assert.equal(relOk.value, 'bg.png');
    assert.equal(relOk.isMediaId, false);

    const absInRootOk = validateMediaPath(validFile, { mediaDir, mediaIds, allowMissing: false });
    assert.equal(absInRootOk.ok, true);
    assert.equal(absInRootOk.value, 'bg.png');
    assert.equal(absInRootOk.isMediaId, false);

    const idOk = validateMediaPath('media-abc123', { mediaDir, mediaIds, allowMissing: false });
    assert.equal(idOk.ok, true);
    assert.equal(idOk.value, 'media-abc123');
    assert.equal(idOk.isMediaId, true);

    const emptyOk = validateMediaPath('', { mediaDir, mediaIds, allowMissing: false });
    assert.equal(emptyOk.ok, true);
    assert.equal(emptyOk.value, '');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('validateTheme enforces media path confinement on bgImage', () => {
  const { dir, mediaDir, symlinkPath } = makeMediaFixture();
  try {
    for (const [label, sample] of REJECTED_PATHS) {
      const res = validateTheme({ name: 'Bad', bgImage: sample }, { mediaDir, allowMissing: false });
      assert.equal(res.ok, false, `expected theme rejection for ${label}: ${sample}`);
    }
    assert.equal(validateTheme({ name: 'Sym', bgImage: symlinkPath }, { mediaDir, allowMissing: false }).ok, false);

    const ok = validateTheme({ name: 'Good', bgImage: 'bg.png' }, { mediaDir, allowMissing: false });
    assert.equal(ok.ok, true);
    assert.equal(ok.value.bgImage, 'bg.png');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('normalizeScheduleItem rejects invalid mediaPath and parseSchedule drops legacy absolute paths', () => {
  const { dir, mediaDir, outsideFile } = makeMediaFixture();
  try {
    assert.throws(
      () =>
        normalizeScheduleItem(
          {
            type: 'media',
            title: 'Bad',
            slides: [{ label: 'S1', text: '', mediaPath: '\\\\attacker\\share\\x.png', mediaType: 'image' }],
          },
          0,
          { mediaDir, allowMissing: false }
        ),
      /Invalid slide mediaPath/i
    );

    const raw = JSON.stringify({
      format: 'jlyw',
      version: 1,
      title: 'Legacy Service',
      items: [
        {
          id: 'item-1',
          type: 'media',
          title: 'Mixed Media',
          slides: [
            { label: 'Old Abs', text: '', mediaPath: outsideFile, mediaType: 'image' },
            { label: 'Valid', text: '', mediaPath: 'bg.png', mediaType: 'image' },
          ],
        },
      ],
    });

    const droppedMedia = [];
    const parsed = parseSchedule(raw, { mediaDir, onInvalidMedia: 'drop', droppedMedia });
    assert.equal(parsed.droppedMediaCount, 1);
    assert.equal(droppedMedia.length, 1);
    assert.equal(parsed.items[0].slides[0].mediaPath, '');
    assert.equal(parsed.items[0].slides[0].mediaType, '');
    assert.equal(parsed.items[0].slides[1].mediaPath, 'bg.png');
    assert.equal(parsed.items[0].slides[1].mediaType, 'image');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
