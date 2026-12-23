'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const MAX_PPTX_FILE_BYTES = 100 * 1024 * 1024; // 100 MB
const MAX_ZIP_ENTRIES = 1000;
const MAX_ENTRY_BYTES = 50 * 1024 * 1024; // 50 MB
const MAX_TOTAL_DECOMPRESSED_BYTES = 200 * 1024 * 1024; // 200 MB

/**
 * Minimal pure-JS ZIP reader using Node built-in zlib.
 * Reads local file headers / central directory entries from a Buffer.
 */
function readZipEntries(buf, opts = {}) {
  const maxFileBytes = opts.maxFileBytes || MAX_PPTX_FILE_BYTES;
  const maxEntries = opts.maxEntries || MAX_ZIP_ENTRIES;
  const maxEntryBytes = opts.maxEntryBytes || MAX_ENTRY_BYTES;
  const maxTotalBytes = opts.maxTotalBytes || MAX_TOTAL_DECOMPRESSED_BYTES;

  if (buf.length > maxFileBytes) {
    throw new Error(`PPTX file exceeds maximum size (${maxFileBytes} bytes).`);
  }

  const entries = new Map();
  let totalDecompressed = 0;
  function trackDecompressed(bytes) {
    totalDecompressed += bytes;
    if (totalDecompressed > maxTotalBytes) {
      throw new Error(`ZIP archive exceeds maximum total decompressed size (${maxTotalBytes} bytes).`);
    }
  }

  // Locate End of Central Directory (EOCD) signature 0x06054b50
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65558); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('Not a valid .pptx (ZIP archive EOCD not found).');
  }
  const cdCount = buf.readUInt16LE(eocdOffset + 10);
  if (cdCount > maxEntries) {
    throw new Error(`ZIP archive exceeds maximum entry count (${maxEntries}).`);
  }
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  let pos = cdOffset;
  for (let i = 0; i < cdCount && pos + 46 <= buf.length; i++) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) break;
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOffset = buf.readUInt32LE(pos + 42);
    const name = buf.toString('utf8', pos + 46, pos + 46 + nameLen);
    pos += 46 + nameLen + extraLen + commentLen;

    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== 0x04034b50) continue;
    const lNameLen = buf.readUInt16LE(localOffset + 26);
    const lExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    if (dataStart > buf.length || dataStart + compSize > buf.length) continue;
    const compData = buf.subarray(dataStart, dataStart + compSize);
    if (method === 0) {
      entries.set(name, () => {
        if (compData.length > maxEntryBytes) {
          throw new Error(`ZIP entry exceeds maximum decompressed size (${maxEntryBytes} bytes).`);
        }
        const out = Buffer.from(compData);
        trackDecompressed(out.length);
        return out;
      });
    } else if (method === 8) {
      entries.set(name, () => {
        let out;
        try {
          out = zlib.inflateRawSync(compData, { maxOutputLength: maxEntryBytes });
        } catch (err) {
          if (err && err.code === 'ERR_BUFFER_TOO_LARGE') {
            throw new Error(`ZIP entry exceeds maximum decompressed size (${maxEntryBytes} bytes).`);
          }
          throw err;
        }
        trackDecompressed(out.length);
        return out;
      });
    }
  }
  return entries;
}

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function extractSlideText(xml) {
  const paragraphs = [];
  const pRegex = /<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g;
  let pm;
  while ((pm = pRegex.exec(xml))) {
    const tRegex = /<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g;
    const runs = [];
    let tm;
    while ((tm = tRegex.exec(pm[1]))) {
      runs.push(decodeXmlEntities(tm[1]));
    }
    const line = runs.join('').trim();
    if (line) paragraphs.push(line);
  }
  return paragraphs.join('\n');
}

/**
 * Parse a .pptx file into My Worship presentation slides (text + extracted media images).
 * Offline, zero external dependencies.
 */
function parsePptxFile(filePath, mediaOutDir = '') {
  const stat = fs.statSync(filePath);
  if (stat.size > MAX_PPTX_FILE_BYTES) {
    throw new Error(`PPTX file exceeds maximum size (${MAX_PPTX_FILE_BYTES} bytes).`);
  }
  const buf = fs.readFileSync(filePath);
  const entries = readZipEntries(buf);
  const slideNames = [...entries.keys()]
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => {
      const na = Number.parseInt(a.match(/slide(\d+)\.xml/)[1], 10);
      const nb = Number.parseInt(b.match(/slide(\d+)\.xml/)[1], 10);
      return na - nb;
    });

  if (slideNames.length === 0) {
    throw new Error('No slides found in PowerPoint file.');
  }

  const imageMap = new Map();
  if (mediaOutDir) {
    fs.mkdirSync(mediaOutDir, { recursive: true });
    for (const [entryName, readFn] of entries.entries()) {
      const m = entryName.match(/^ppt\/media\/(.+\.(?:png|jpe?g|webp|gif))$/i);
      if (!m) continue;
      const safeName = `${Date.now()}-${m[1].replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      const dest = path.join(mediaOutDir, safeName);
      fs.writeFileSync(dest, readFn());
      imageMap.set(entryName, dest);
    }
  }

  const slides = slideNames.map((slideName, idx) => {
    const xml = entries.get(slideName)().toString('utf8');
    const text = extractSlideText(xml);
    let imagePath = '';
    const relsName = slideName.replace('ppt/slides/', 'ppt/slides/_rels/') + '.rels';
    if (entries.has(relsName) && imageMap.size > 0) {
      const relsXml = entries.get(relsName)().toString('utf8');
      const targetMatch = relsXml.match(/Target="\.\.\/media\/([^"]+\.(?:png|jpe?g|webp|gif))"/i);
      if (targetMatch) {
        const key = `ppt/media/${targetMatch[1]}`;
        imagePath = imageMap.get(key) || '';
      }
    }
    return {
      label: `Slide ${idx + 1}`,
      text,
      imagePath,
    };
  });

  const title = path.basename(filePath, path.extname(filePath));
  return { title, slides };
}

module.exports = {
  MAX_PPTX_FILE_BYTES,
  MAX_ZIP_ENTRIES,
  MAX_ENTRY_BYTES,
  MAX_TOTAL_DECOMPRESSED_BYTES,
  readZipEntries,
  extractSlideText,
  parsePptxFile,
};
