'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');

const {
  MAX_PPTX_FILE_BYTES,
  MAX_ZIP_ENTRIES,
  MAX_ENTRY_BYTES,
  MAX_TOTAL_DECOMPRESSED_BYTES,
  readZipEntries,
  parsePptxFile,
} = require('../src/core/pptx');
const { validateMediaPath } = require('../src/core/validate');

const ROOT = path.resolve(__dirname, '..');

function buildZip(entries) {
  const localParts = [];
  const cdParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const method = entry.method ?? 8;
    const raw = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data || '');
    const comp = method === 8 ? zlib.deflateRawSync(raw) : raw;

    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt32LE(comp.length, 18);
    lfh.writeUInt32LE(raw.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    localParts.push(lfh, nameBuf, comp);

    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt32LE(comp.length, 20);
    cdh.writeUInt32LE(raw.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt32LE(offset, 42);
    cdParts.push(cdh, nameBuf);

    offset += lfh.length + nameBuf.length + comp.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt16LE(entries.length, 12);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

test('pptx: rejects input file over 100 MB cap', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-pptx-cap-'));
  const bigPath = path.join(tmpDir, 'oversized.pptx');
  try {
    const fd = fs.openSync(bigPath, 'w');
    fs.ftruncateSync(fd, MAX_PPTX_FILE_BYTES + 1);
    fs.closeSync(fd);
    assert.throws(() => parsePptxFile(bigPath), /maximum size/i);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('pptx: rejects ZIP with central-directory entry count over 1000', () => {
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(MAX_ZIP_ENTRIES + 1, 10);
  eocd.writeUInt16LE(MAX_ZIP_ENTRIES + 1, 12);
  assert.throws(() => readZipEntries(eocd), /entry count/i);
});

test('pptx: rejects deflated entry exceeding per-entry maxOutputLength', () => {
  const overEntry = Buffer.alloc(MAX_ENTRY_BYTES + 1);
  const zip = buildZip([{ name: 'ppt/slides/slide1.xml', data: overEntry, method: 8 }]);
  const entries = readZipEntries(zip);
  assert.throws(() => entries.get('ppt/slides/slide1.xml')(), /maximum decompressed size/i);
});

test('pptx: rejects archive exceeding total decompressed bytes cap (200 MB)', () => {
  const chunk = Buffer.alloc(45 * 1024 * 1024); // < 50 MB each, 5 * 45 = 225 MB > 200 MB
  const items = Array.from({ length: 5 }, (_, i) => ({
    name: `ppt/slides/slide${i + 1}.xml`,
    data: chunk,
    method: 8,
  }));
  const zip = buildZip(items);
  const entries = readZipEntries(zip);
  assert.throws(() => {
    for (const readFn of entries.values()) readFn();
  }, /total decompressed size/i);
  assert.ok(5 * chunk.length > MAX_TOTAL_DECOMPRESSED_BYTES);
});

test('marks:optimizeForLoop rejects unknown id and path outside media dir', () => {
  const mainJs = fs.readFileSync(path.join(ROOT, 'src/main/main.js'), 'utf8');
  const start = mainJs.indexOf("handle('marks:optimizeForLoop'");
  const block = mainJs.slice(start, mainJs.indexOf("execFile(", start));
  assert.match(block, /if \(!media\) \{\s*return \{ ok: false, error:/);
  assert.equal(block.includes('media ? media.filePath : id'), false);
  assert.match(block, /validateMediaPath\(media\.filePath,\s*\{[\s\S]*mediaDir[\s\S]*mediaIds:\s*new Set\(\)/);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-opt-'));
  const mediaDir = path.join(tmpDir, 'media');
  const outsideFile = path.join(tmpDir, 'secret.mp4');
  try {
    fs.mkdirSync(mediaDir, { recursive: true });
    fs.writeFileSync(outsideFile, 'x');
    const check = validateMediaPath(outsideFile, { mediaDir, mediaIds: new Set(), allowMissing: false });
    assert.equal(check.ok, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('reports:save sanitizes filename with path.basename and caps content at 10 MB', () => {
  const mainJs = fs.readFileSync(path.join(ROOT, 'src/main/main.js'), 'utf8');
  const start = mainJs.indexOf("handle('reports:save'");
  const block = mainJs.slice(start, mainJs.indexOf("dialog.showSaveDialog", start));
  assert.match(block, /path\.basename\(cleanString\(payload\.filename,\s*120\)/);
  assert.match(block, /Buffer\.byteLength\(content,\s*'utf8'\)\s*>\s*10\s*\*\s*1024\s*\*\s*1024/);
});

test('share:runFunnel allow-lists only on or off', () => {
  const mainJs = fs.readFileSync(path.join(ROOT, 'src/main/main.js'), 'utf8');
  const start = mainJs.indexOf("handle('share:runFunnel'");
  const block = mainJs.slice(start, mainJs.indexOf("execFile(", start));
  assert.match(block, /if \(action !== 'on' && action !== 'off'\)\s*\{\s*return \{ ok: false, error: 'Invalid funnel action\.' \};/);
});
