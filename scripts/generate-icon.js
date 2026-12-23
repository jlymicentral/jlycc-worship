'use strict';

// Generates a plain 512x512 PNG icon (build/icon.png) using only Node built-ins.
// Original geometric design: deep indigo rounded badge with warm gold cross & light halo.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const SIZE = 512;

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function clampByte(n) {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function inRoundedRect(x, y, size, radius) {
  const pad = 20;
  const min = pad;
  const max = size - pad;
  if (x < min || x >= max || y < min || y >= max) return false;
  const rx = x < min + radius ? min + radius - x : x > max - radius ? x - (max - radius) : 0;
  const ry = y < min + radius ? min + radius - y : y > max - radius ? y - (max - radius) : 0;
  return rx * rx + ry * ry <= radius * radius;
}

function renderPixels() {
  const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE);
  const cx = SIZE / 2;
  const cy = SIZE / 2;

  for (let y = 0; y < SIZE; y += 1) {
    const rowStart = y * (SIZE * 4 + 1);
    raw[rowStart] = 0; // filter: None
    for (let x = 0; x < SIZE; x += 1) {
      const idx = rowStart + 1 + x * 4;
      if (!inRoundedRect(x, y, SIZE, 84)) {
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
        continue;
      }

      // Indigo gradient background
      const t = y / SIZE;
      let r = 18 + t * 14;
      let g = 34 + t * 18;
      let b = 82 + t * 28;

      // Soft warm radial glow
      const dx = x - cx;
      const dy = y - (cy - 22);
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < 175) {
        const glow = (1 - dist / 175) ** 2 * 0.45;
        r = r * (1 - glow) + 251 * glow;
        g = g * (1 - glow) + 191 * glow;
        b = b * (1 - glow) + 36 * glow;
      }

      // Simple geometric cross silhouette in crisp warm white/gold
      const inVert = Math.abs(x - cx) <= 24 && y >= 118 && y <= 394;
      const inHoriz = Math.abs(y - 210) <= 24 && x >= 156 && x <= 356;
      if (inVert || inHoriz) {
        r = 255;
        g = 247;
        b = 220;
      }

      raw[idx] = clampByte(r);
      raw[idx + 1] = clampByte(g);
      raw[idx + 2] = clampByte(b);
      raw[idx + 3] = 255;
    }
  }
  return raw;
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
ihdr[10] = 0;
ihdr[11] = 0;
ihdr[12] = 0;

const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(renderPixels(), { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);

const outPath = path.join(__dirname, '..', 'build', 'icon.png');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, png);
console.log(`Generated ${outPath} (${png.length} bytes)`);
