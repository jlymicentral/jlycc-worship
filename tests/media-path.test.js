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

function makeWin32Fs(entries) {
  const map = new Map();
  for (const [k, v] of Object.entries(entries)) {
    map.set(k.toLowerCase(), v);
  }
  const lookup = (p) => map.get(path.win32.resolve(p).toLowerCase());
  return {
    existsSync: (p) => Boolean(lookup(p)),
    realpathSync: (p) => {
      const entry = lookup(p);
      if (!entry) {
        const err = new Error('ENOENT');
        err.code = 'ENOENT';
        throw err;
      }
      return entry.real;
    },
    lstatSync: (p) => {
      const entry = lookup(p);
      if (!entry) {
        const err = new Error('ENOENT');
        err.code = 'ENOENT';
        throw err;
      }
      return {
        isSymbolicLink: () => Boolean(entry.symlink),
      };
    },
  };
}

test('validateMediaPath win32 semantics: accepts inside userData/media (8.3, case, separators), rejects escapes', () => {
  const mediaShort = 'C:\\Users\\RUNNER~1\\AppData\\Local\\Temp\\jlyw-1\\media';
  const mediaLong = 'C:\\Users\\runneradmin\\AppData\\Local\\Temp\\jlyw-1\\media';
  const fsImpl = makeWin32Fs({
    [mediaShort]: { real: mediaLong },
    [mediaLong]: { real: mediaLong },
    [`${mediaLong}\\bg.png`]: { real: `${mediaLong}\\bg.png` },
    [`${mediaShort}\\bg.png`]: { real: `${mediaLong}\\bg.png` },
    [`${mediaLong}\\sub`]: { real: `${mediaLong}\\sub` },
    [`${mediaLong}\\sub\\bg.png`]: { real: `${mediaLong}\\sub\\bg.png` },
    [`${mediaLong}\\link.png`]: { real: 'C:\\Users\\runneradmin\\secret.png', symlink: true },
    [`${mediaLong}\\CON.png`]: { real: `${mediaLong}\\CON.png` },
    'C:\\Users\\runneradmin\\AppData\\Local\\Temp\\jlyw-1\\media2\\bg.png': {
      real: 'C:\\Users\\runneradmin\\AppData\\Local\\Temp\\jlyw-1\\media2\\bg.png',
    },
    'C:\\Users\\runneradmin\\secret.png': { real: 'C:\\Users\\runneradmin\\secret.png' },
    'D:\\Users\\runneradmin\\AppData\\Local\\Temp\\jlyw-1\\media\\bg.png': {
      real: 'D:\\Users\\runneradmin\\AppData\\Local\\Temp\\jlyw-1\\media\\bg.png',
    },
  });

  const opts = {
    mediaDir: mediaShort,
    mediaIds: new Set(['media-abc123']),
    allowMissing: false,
    platform: 'win32',
    pathImpl: path.win32,
    fsImpl,
  };

  // Accepted: relative, absolute with 8.3 short name, absolute with long realpath,
  // mixed case, forward slashes, nested subdirectory, valid media ID.
  assert.deepEqual(validateMediaPath('bg.png', opts), {
    ok: true,
    value: 'bg.png',
    resolvedPath: `${mediaLong}\\bg.png`,
    isMediaId: false,
  });
  assert.deepEqual(validateMediaPath(`${mediaShort}\\bg.png`, opts), {
    ok: true,
    value: 'bg.png',
    resolvedPath: `${mediaLong}\\bg.png`,
    isMediaId: false,
  });
  assert.deepEqual(validateMediaPath(`${mediaLong}\\bg.png`, opts), {
    ok: true,
    value: 'bg.png',
    resolvedPath: `${mediaLong}\\bg.png`,
    isMediaId: false,
  });
  const mixedCase = validateMediaPath(mediaLong.toLowerCase() + '/BG.PNG', opts);
  assert.equal(mixedCase.ok, true);
  assert.equal(mixedCase.value, 'BG.PNG');
  assert.equal(mixedCase.isMediaId, false);
  assert.equal(mixedCase.resolvedPath.toLowerCase(), `${mediaLong}\\BG.PNG`.toLowerCase());
  assert.deepEqual(validateMediaPath('sub/bg.png', opts), {
    ok: true,
    value: 'sub\\bg.png',
    resolvedPath: `${mediaLong}\\sub\\bg.png`,
    isMediaId: false,
  });
  assert.equal(validateMediaPath('media-abc123', opts).isMediaId, true);

  // Accepted when root is long realpath and target uses 8.3 short name.
  const longRootOpts = { ...opts, mediaDir: mediaLong };
  assert.equal(validateMediaPath(`${mediaShort}\\bg.png`, longRootOpts).ok, true);

  // Rejected: UNC, extended-length device path, drive-relative, different drive,
  // sibling prefix directory (media2 vs media), traversal, outside file, symlink, reserved name.
  const winRejected = [
    '\\\\attacker\\share\\evil.png',
    '//attacker/share/evil.png',
    '\\\\?\\C:\\Windows\\System32\\evil.png',
    'C:bg.png',
    'C:\\Users\\runneradmin\\secret.png',
    'C:\\Users\\runneradmin\\AppData\\Local\\Temp\\jlyw-1\\media2\\bg.png',
    'D:\\Users\\runneradmin\\AppData\\Local\\Temp\\jlyw-1\\media\\bg.png',
    '..\\secret.png',
    'sub\\..\\..\\secret.png',
    'link.png',
    `${mediaLong}\\link.png`,
    'CON.png',
  ];
  for (const sample of winRejected) {
    assert.equal(validateMediaPath(sample, opts).ok, false, `expected win32 rejection for ${sample}`);
  }
});
