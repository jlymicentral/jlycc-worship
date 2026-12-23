'use strict';

const fs = require('node:fs');
const path = require('node:path');

const COLOR_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const WINDOWS_RESERVED_NAME_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i;
const WINDOWS_DRIVE_RE = /^[a-zA-Z]:/;
const URL_SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]+:/;
const MEDIA_ID_RE = /^media-[a-zA-Z0-9_-]+$/;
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

/**
 * Resolve a target path safely inside `root`, rejecting traversal, symlinks,
 * null bytes, Windows reserved device names, and disallowed file extensions.
 */
function resolveSafePath(root, targetPath, { ext = null, allowMissing = false } = {}) {
  if (typeof root !== 'string' || !root.trim()) {
    throw new Error('Allowed root directory is not configured.');
  }
  if (typeof targetPath !== 'string' || !targetPath.trim()) {
    throw new Error('Path is required.');
  }
  if (root.includes('\0') || targetPath.includes('\0')) {
    throw new Error('Invalid path.');
  }

  const rootResolved = path.resolve(root);
  const rootReal = fs.existsSync(rootResolved) ? fs.realpathSync(rootResolved) : rootResolved;

  const trimmed = targetPath.trim();
  const inRoot = (p) => p === rootReal || p.startsWith(rootReal + path.sep);
  let candidate;
  if (path.isAbsolute(trimmed)) {
    const abs = path.resolve(trimmed);
    if (inRoot(abs)) {
      candidate = abs;
    } else if (abs === rootResolved || abs.startsWith(rootResolved + path.sep)) {
      // Normalize OS-level root aliases (e.g. /var -> /private/var on macOS)
      // without following any symlinks inside the root directory.
      candidate = path.join(rootReal, path.relative(rootResolved, abs));
    } else {
      throw new Error('Path is outside the allowed directory.');
    }
  } else {
    candidate = path.resolve(rootReal, trimmed);
  }

  if (!inRoot(candidate)) {
    throw new Error('Path is outside the allowed directory.');
  }

  // Walk each existing segment inside root to reject symlinks anywhere in the path,
  // and reject Windows reserved device names in any segment.
  const rel = path.relative(rootReal, candidate);
  if (rel) {
    const parts = rel.split(path.sep);
    for (const part of parts) {
      if (WINDOWS_RESERVED_NAME_RE.test(part)) {
        throw new Error('Reserved device name is not allowed.');
      }
    }
    let current = rootReal;
    for (let i = 0; i < parts.length; i += 1) {
      current = path.join(current, parts[i]);
      let lstat;
      try {
        lstat = fs.lstatSync(current);
      } catch (err) {
        if (err && err.code === 'ENOENT') {
          if (!allowMissing) {
            throw new Error('File not found.');
          }
          break;
        }
        throw new Error('Invalid path.');
      }
      if (lstat.isSymbolicLink()) {
        throw new Error('Symlinks are not allowed.');
      }
      const realCurrent = fs.realpathSync(current);
      if (!inRoot(realCurrent)) {
        throw new Error('Path is outside the allowed directory.');
      }
    }
  } else if (!fs.existsSync(rootReal) && !allowMissing) {
    throw new Error('File not found.');
  }

  if (ext !== null && ext !== undefined) {
    const allowed = (Array.isArray(ext) ? ext : [ext]).map((e) =>
      String(e || '').toLowerCase().startsWith('.') ? String(e).toLowerCase() : `.${String(e).toLowerCase()}`
    );
    const actualExt = path.extname(candidate).toLowerCase();
    if (!allowed.includes(actualExt)) {
      throw new Error(`Invalid file extension. Allowed: ${allowed.join(', ')}.`);
    }
  }

  return candidate;
}

/**
 * Validate a slide `mediaPath` or theme `bgImage`.
 * Accepts:
 *  - empty string (no media)
 *  - a media-library ID (checked against `mediaIds` when provided)
 *  - a path inside `mediaDir` (confined via resolveSafePath: realpath, no symlinks)
 * Rejects UNC (`\\host\share`, `//host`), extended-length device paths (`\\?\`),
 * URL schemes (`file:`, `http:`, `https:`, etc.), Windows drive-absolute paths,
 * `..` traversal, null bytes, and paths outside `mediaDir`.
 */
function validateMediaPath(rawPath, { mediaDir = null, mediaIds = null, allowMissing = false } = {}) {
  if (rawPath === undefined || rawPath === null || rawPath === '') {
    return { ok: true, value: '', resolvedPath: '', isMediaId: false };
  }
  if (typeof rawPath !== 'string') {
    return { ok: false, error: 'Media path must be a string.' };
  }
  if (rawPath.includes('\0')) {
    return { ok: false, error: 'Invalid media path.' };
  }
  const trimmed = rawPath.trim();
  if (!trimmed) {
    return { ok: true, value: '', resolvedPath: '', isMediaId: false };
  }
  if (trimmed.length > 1024) {
    return { ok: false, error: 'Media path exceeds max length.' };
  }

  // Reject UNC paths (\\host\share, //host), device paths (\\?\..., \\.\...), URLs (file:, http:, https:, ...),
  // and Windows drive-absolute paths (C:\..., C:/..., C:...).
  if (trimmed.startsWith('\\\\') || trimmed.startsWith('//')) {
    return { ok: false, error: 'UNC and device media paths are not allowed.' };
  }
  if (URL_SCHEME_RE.test(trimmed)) {
    return { ok: false, error: 'URL media paths are not allowed.' };
  }
  if (WINDOWS_DRIVE_RE.test(trimmed)) {
    return { ok: false, error: 'Drive-absolute media paths are not allowed.' };
  }

  // Reject path traversal segments anywhere in the value.
  if (trimmed.split(/[\\/]/).includes('..')) {
    return { ok: false, error: 'Media path traversal (..) is not allowed.' };
  }

  const idSet = mediaIds instanceof Set
    ? mediaIds
    : Array.isArray(mediaIds)
      ? new Set(mediaIds)
      : null;

  // Media-library ID match.
  if (idSet && idSet.has(trimmed)) {
    return { ok: true, value: trimmed, resolvedPath: '', isMediaId: true };
  }
  if (!idSet && MEDIA_ID_RE.test(trimmed) && !path.extname(trimmed)) {
    return { ok: true, value: trimmed, resolvedPath: '', isMediaId: true };
  }

  // File path check: if mediaDir is configured, strictly confine via resolveSafePath.
  if (mediaDir) {
    try {
      const resolved = resolveSafePath(mediaDir, trimmed, { allowMissing });
      const rootResolved = path.resolve(mediaDir);
      const rootReal = fs.existsSync(rootResolved) ? fs.realpathSync(rootResolved) : rootResolved;
      const rel = path.relative(rootReal, resolved);
      if (!rel) {
        return { ok: false, error: 'Media path must point to a file inside userData/media.' };
      }
      return { ok: true, value: rel, resolvedPath: resolved, isMediaId: false };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : 'Invalid media path.' };
    }
  }

  // Without mediaDir configured (e.g. pure unit/store validation), reject any absolute path.
  if (path.isAbsolute(trimmed)) {
    return { ok: false, error: 'Absolute media paths are not allowed.' };
  }

  // Reject reserved Windows device names in relative segments.
  for (const part of trimmed.split(/[\\/]/)) {
    if (part && WINDOWS_RESERVED_NAME_RE.test(part)) {
      return { ok: false, error: 'Reserved device name is not allowed.' };
    }
  }

  return { ok: true, value: trimmed, resolvedPath: '', isMediaId: false };
}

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

function validateTheme(input, options = {}) {
  if (!isPlainObject(input)) return { ok: false, error: 'Theme payload must be an object.' };
  const name = cleanString(input.name, 100);
  if (!name) return { ok: false, error: 'Theme name is required.' };
  const id = cleanString(input.id, 100);
  const bgColor = cleanColor(input.bgColor, '#0b1020');
  const bgCheck = validateMediaPath(input.bgImage, options);
  if (!bgCheck.ok) return { ok: false, error: `Invalid theme bgImage: ${bgCheck.error}` };
  const bgImage = bgCheck.value;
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
  WINDOWS_RESERVED_NAME_RE,
  isPlainObject,
  cleanString,
  cleanColor,
  clampNumber,
  resolveSafePath,
  validateMediaPath,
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
