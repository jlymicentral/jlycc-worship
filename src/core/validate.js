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

const ALLOWED_TOKEN_SCOPES = new Set(['read', 'live', 'write']);

function validateTokenInput(input) {
  if (!isPlainObject(input)) return { ok: false, error: 'Token payload must be an object.' };
  const name = cleanString(input.name, 80);
  if (!name) return { ok: false, error: 'Token name is required.' };
  const scope = cleanString(input.scope, 16) || 'read';
  if (!ALLOWED_TOKEN_SCOPES.has(scope)) {
    return { ok: false, error: `Invalid token scope "${scope}". Allowed: read, live, write.` };
  }
  return { ok: true, value: { name, scope } };
}

function validateSongsImport(input) {
  if (!isPlainObject(input)) return { ok: false, error: 'Import payload must be an object.' };
  if (typeof input.text === 'string') {
    if (!input.text.trim()) return { ok: false, error: 'Import text is empty.' };
    if (input.text.length > 500000) return { ok: false, error: 'Import text exceeds max length.' };
    return { ok: true, value: { text: input.text, songs: null } };
  }
  if (Array.isArray(input.songs)) {
    if (input.songs.length === 0) return { ok: false, error: 'songs array is empty.' };
    if (input.songs.length > 200) return { ok: false, error: 'Cannot import more than 200 songs at once.' };
    const validated = [];
    for (let i = 0; i < input.songs.length; i += 1) {
      const res = validateSong(input.songs[i]);
      if (!res.ok) return { ok: false, error: `Song ${i}: ${res.error}` };
      validated.push(res.value);
    }
    return { ok: true, value: { text: null, songs: validated } };
  }
  return { ok: false, error: 'Provide either "text" (string) or "songs" (array).' };
}

function validateReorder(input) {
  if (!isPlainObject(input)) return { ok: false, error: 'Reorder payload must be an object.' };
  const fromIndex = Number(input.fromIndex);
  const toIndex = Number(input.toIndex);
  if (!Number.isInteger(fromIndex) || fromIndex < 0) {
    return { ok: false, error: 'fromIndex must be a non-negative integer.' };
  }
  if (!Number.isInteger(toIndex) || toIndex < 0) {
    return { ok: false, error: 'toIndex must be a non-negative integer.' };
  }
  return { ok: true, value: { fromIndex, toIndex } };
}

function validateGoto(input) {
  if (!isPlainObject(input)) return { ok: false, error: 'Goto payload must be an object.' };
  const itemIndex = Number(input.itemIndex);
  const slideIndex = input.slideIndex === undefined ? 0 : Number(input.slideIndex);
  if (!Number.isInteger(itemIndex) || itemIndex < 0) {
    return { ok: false, error: 'itemIndex must be a non-negative integer.' };
  }
  if (!Number.isInteger(slideIndex) || slideIndex < 0) {
    return { ok: false, error: 'slideIndex must be a non-negative integer.' };
  }
  return { ok: true, value: { itemIndex, slideIndex } };
}

function validateBootstrap(input) {
  if (input === undefined || input === null) return { ok: true, value: { songsFolder: '' } };
  if (!isPlainObject(input)) return { ok: false, error: 'Bootstrap payload must be an object.' };
  const songsFolder = typeof input.songsFolder === 'string' ? input.songsFolder.trim().slice(0, 1024) : '';
  const preferExternalDisplay = input.preferExternalDisplay !== false;
  return { ok: true, value: { songsFolder, preferExternalDisplay } };
}

function validateConnectorPull(input) {
  if (input === undefined || input === null) return { ok: true, value: { date: '', bibleId: 'kjv', replaceSchedule: false } };
  if (!isPlainObject(input)) return { ok: false, error: 'Pull payload must be an object.' };
  const date = typeof input.date === 'string' ? input.date.trim().slice(0, 32) : '';
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return { ok: false, error: 'date must be formatted as YYYY-MM-DD.' };
  }
  const bibleId = cleanString(input.bibleId, 64) || 'kjv';
  const replaceSchedule = Boolean(input.replaceSchedule);
  return { ok: true, value: { date, bibleId, replaceSchedule } };
}

module.exports = {
  ALLOWED_WS_COMMANDS,
  ALLOWED_TOKEN_SCOPES,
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
  validateTokenInput,
  validateSongsImport,
  validateReorder,
  validateGoto,
  validateBootstrap,
  validateConnectorPull,
};
