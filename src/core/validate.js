'use strict';

const COLOR_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const ALLOWED_ALIGN = new Set(['left', 'center', 'right']);
const ALLOWED_WS_COMMANDS = new Set([
  'auth',
  'next',
  'prev',
  'nextItem',
  'prevItem',
  'clear',
  'logo',
  'black',
  'getState',
]);

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function cleanString(v, maxLen = 500) {
  if (typeof v !== 'string') return '';
  return v.trim().slice(0, maxLen);
}

function cleanColor(v, fallback = '#000000') {
  if (typeof v !== 'string') return fallback;
  const trimmed = v.trim();
  return COLOR_RE.test(trimmed) ? trimmed : fallback;
}

function clampNumber(v, min, max, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function validateSong(input) {
  if (!isPlainObject(input)) return { ok: false, error: 'Song payload must be an object.' };
  const title = cleanString(input.title, 200);
  if (!title) return { ok: false, error: 'Song title is required.' };
  const author = cleanString(input.author, 200);
  const lyrics = typeof input.lyrics === 'string' ? input.lyrics.slice(0, 50000) : '';
  const id = cleanString(input.id, 100);
  return { ok: true, value: { id, title, author, lyrics } };
}

function validateTheme(input) {
  if (!isPlainObject(input)) return { ok: false, error: 'Theme payload must be an object.' };
  const name = cleanString(input.name, 100);
  if (!name) return { ok: false, error: 'Theme name is required.' };
  const id = cleanString(input.id, 100);
  const bgColor = cleanColor(input.bgColor, '#0b1020');
  const bgImage = cleanString(input.bgImage, 1024);
  const fontFamily = cleanString(input.fontFamily, 120) || 'Segoe UI, Arial, sans-serif';
  const fontSize = clampNumber(input.fontSize, 16, 140, 54);
  const fontColor = cleanColor(input.fontColor, '#ffffff');
  const textShadow = Boolean(input.textShadow);
  const align = ALLOWED_ALIGN.has(input.align) ? input.align : 'center';

  return {
    ok: true,
    value: { id, name, bgColor, bgImage, fontFamily, fontSize, fontColor, textShadow, align },
  };
}

function validatePresentation(input) {
  if (!isPlainObject(input)) return { ok: false, error: 'Presentation payload must be an object.' };
  const title = cleanString(input.title, 200);
  if (!title) return { ok: false, error: 'Presentation title is required.' };
  const id = cleanString(input.id, 100);
  const rawSlides = Array.isArray(input.slides) ? input.slides : [];
  const slides = rawSlides.slice(0, 200).map((s, idx) => ({
    label: cleanString(isPlainObject(s) ? s.label : '', 80) || `Slide ${idx + 1}`,
    text: typeof (isPlainObject(s) ? s.text : s) === 'string'
      ? (isPlainObject(s) ? s.text : s).slice(0, 5000)
      : '',
  }));

  return { ok: true, value: { id, title, slides } };
}

function validateAlert(input) {
  if (!isPlainObject(input)) return { ok: false, error: 'Alert payload must be an object.' };
  return { ok: true, value: { text: cleanString(input.text, 300) } };
}

function validateCountdown(input) {
  if (!isPlainObject(input)) return { ok: false, error: 'Countdown payload must be an object.' };
  const minutes = clampNumber(input.minutes, 0, 240, 0);
  const label = cleanString(input.label, 80);
  return { ok: true, value: { minutes, label } };
}

function validateWsMessage(raw) {
  if (typeof raw !== 'string') return { ok: false, error: 'Message must be a JSON string.' };
  if (raw.length > 4096) return { ok: false, error: 'Message exceeds max length.' };

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'Invalid JSON.' };
  }

  if (!isPlainObject(parsed)) return { ok: false, error: 'Message must be a JSON object.' };

  const cmd = cleanString(parsed.cmd || parsed.command || parsed.type, 32);
  if (!ALLOWED_WS_COMMANDS.has(cmd)) {
    return { ok: false, error: `Unknown command: "${cmd}".` };
  }

  const code = typeof parsed.code === 'string' ? parsed.code.trim().slice(0, 64) : '';
  return { ok: true, value: { cmd, code } };
}

module.exports = {
  ALLOWED_WS_COMMANDS,
  isPlainObject,
  cleanString,
  cleanColor,
  clampNumber,
  validateSong,
  validateTheme,
  validatePresentation,
  validateAlert,
  validateCountdown,
  validateWsMessage,
};
