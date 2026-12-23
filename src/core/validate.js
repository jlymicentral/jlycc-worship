'use strict';

const fs = require('node:fs');
const path = require('node:path');

const COLOR_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const WINDOWS_RESERVED_NAME_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i;
const WINDOWS_DRIVE_RE = /^[a-zA-Z]:/;
const WINDOWS_DRIVE_ABS_RE = /^[a-zA-Z]:[\\/]/;
const URL_SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]+:/;
const MEDIA_ID_RE = /^media-[a-zA-Z0-9_-]+$/;
const ALLOWED_ALIGN = new Set(['left', 'center', 'right']);
const ALLOWED_VALIGN = new Set(['top', 'middle', 'bottom']);
const ALLOWED_THEME_CATEGORY = new Set(['all', 'song', 'scripture', 'presentation']);
const GRADIENT_RE = /^(linear|radial)-gradient\([#a-zA-Z0-9.,%\s()-]+\)$/;
const ALLOWED_WS_COMMANDS = new Set([
  'auth',
  'goLive',
  'next',
  'prev',
  'nextItem',
  'prevItem',
  'clear',
  'logo',
  'black',
  'getState',
  'jumpToMark',
]);

function isSubpath(rootPath, candidatePath, pathMod, caseInsensitive) {
  const lhs = caseInsensitive ? rootPath.toLowerCase() : rootPath;
  const rhs = caseInsensitive ? candidatePath.toLowerCase() : candidatePath;
  const rel = pathMod.relative(lhs, rhs);
  if (!rel) return true;
  if (pathMod.isAbsolute(rel)) return false;
  return rel.split(pathMod.sep)[0] !== '..';
}

/**
 * Resolve a target path safely inside `root`, rejecting traversal, symlinks,
 * null bytes, Windows reserved device names, and disallowed file extensions.
 */
function resolveSafePath(
  root,
  targetPath,
  { ext = null, allowMissing = false, platform = process.platform, pathImpl = null, fsImpl = fs } = {}
) {
  if (typeof root !== 'string' || !root.trim()) {
    throw new Error('Allowed root directory is not configured.');
  }
  if (typeof targetPath !== 'string' || !targetPath.trim()) {
    throw new Error('Path is required.');
  }
  if (root.includes('\0') || targetPath.includes('\0')) {
    throw new Error('Invalid path.');
  }

  const isWin = platform === 'win32';
  const pathMod = pathImpl || (isWin ? path.win32 : path);

  const rootResolved = pathMod.resolve(root);
  const rootReal = fsImpl.existsSync(rootResolved) ? fsImpl.realpathSync(rootResolved) : rootResolved;

  const trimmed = targetPath.trim();
  const inRoot = (p) => isSubpath(rootReal, p, pathMod, isWin);
  let candidate;
  if (pathMod.isAbsolute(trimmed)) {
    const abs = pathMod.resolve(trimmed);
    if (inRoot(abs)) {
      candidate = abs;
    } else if (isSubpath(rootResolved, abs, pathMod, isWin)) {
      // Normalize OS-level root aliases (e.g. /var -> /private/var on macOS,
      // 8.3 short names like RUNNER~1 -> runneradmin on Windows)
      // without following any symlinks inside the root directory.
      candidate = pathMod.join(rootReal, pathMod.relative(rootResolved, abs));
    } else if (fsImpl.existsSync(abs)) {
      // Handle mismatched alias forms between root and target (e.g. target uses
      // 8.3 short name while root already uses realpath). Reject symlinks and
      // require the target's realpath to stay strictly inside rootReal.
      const lstatAbs = fsImpl.lstatSync(abs);
      if (lstatAbs.isSymbolicLink()) {
        throw new Error('Symlinks are not allowed.');
      }
      const targetReal = fsImpl.realpathSync(abs);
      if (inRoot(targetReal)) {
        candidate = targetReal;
      } else {
        throw new Error('Path is outside the allowed directory.');
      }
    } else {
      throw new Error('Path is outside the allowed directory.');
    }
  } else {
    candidate = pathMod.resolve(rootReal, trimmed);
  }

  if (!inRoot(candidate)) {
    throw new Error('Path is outside the allowed directory.');
  }

  // Walk each existing segment inside root to reject symlinks anywhere in the path,
  // and reject Windows reserved device names in any segment.
  const rel = pathMod.relative(rootReal, candidate);
  if (rel) {
    const parts = rel.split(pathMod.sep);
    for (const part of parts) {
      if (WINDOWS_RESERVED_NAME_RE.test(part)) {
        throw new Error('Reserved device name is not allowed.');
      }
    }
    let current = rootReal;
    for (let i = 0; i < parts.length; i += 1) {
      current = pathMod.join(current, parts[i]);
      let lstat;
      try {
        lstat = fsImpl.lstatSync(current);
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
      const realCurrent = fsImpl.realpathSync(current);
      if (!inRoot(realCurrent)) {
        throw new Error('Path is outside the allowed directory.');
      }
    }
  } else if (!fsImpl.existsSync(rootReal) && !allowMissing) {
    throw new Error('File not found.');
  }

  if (ext !== null && ext !== undefined) {
    const allowed = (Array.isArray(ext) ? ext : [ext]).map((e) =>
      String(e || '').toLowerCase().startsWith('.') ? String(e).toLowerCase() : `.${String(e).toLowerCase()}`
    );
    const actualExt = pathMod.extname(candidate).toLowerCase();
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
function validateMediaPath(
  rawPath,
  {
    mediaDir = null,
    mediaIds = null,
    allowMissing = false,
    platform = process.platform,
    pathImpl = null,
    fsImpl = fs,
  } = {}
) {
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

  const isWin = platform === 'win32';
  const pathMod = pathImpl || (isWin ? path.win32 : path);

  // Reject UNC paths (\\host\share, //host), device paths (\\?\..., \\.\...), URLs (file:, http:, https:, ...).
  if (trimmed.startsWith('\\\\') || trimmed.startsWith('//')) {
    return { ok: false, error: 'UNC and device media paths are not allowed.' };
  }
  if (URL_SCHEME_RE.test(trimmed)) {
    return { ok: false, error: 'URL media paths are not allowed.' };
  }
  // Drive-letter paths are only permitted when running on Windows with a configured
  // mediaDir and a full drive-absolute form (C:\... or C:/...); resolveSafePath then
  // strictly confines them to mediaDir.
  if (WINDOWS_DRIVE_RE.test(trimmed)) {
    if (!mediaDir || !isWin || !WINDOWS_DRIVE_ABS_RE.test(trimmed)) {
      return { ok: false, error: 'Drive-absolute media paths are not allowed.' };
    }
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
  if (!idSet && MEDIA_ID_RE.test(trimmed) && !pathMod.extname(trimmed)) {
    return { ok: true, value: trimmed, resolvedPath: '', isMediaId: true };
  }

  // File path check: if mediaDir is configured, strictly confine via resolveSafePath.
  if (mediaDir) {
    try {
      const resolved = resolveSafePath(mediaDir, trimmed, { allowMissing, platform, pathImpl, fsImpl });
      const rootResolved = pathMod.resolve(mediaDir);
      const rootReal = fsImpl.existsSync(rootResolved) ? fsImpl.realpathSync(rootResolved) : rootResolved;
      const rel = pathMod.relative(rootReal, resolved);
      if (!rel) {
        return { ok: false, error: 'Media path must point to a file inside userData/media.' };
      }
      return { ok: true, value: rel, resolvedPath: resolved, isMediaId: false };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : 'Invalid media path.' };
    }
  }

  // Without mediaDir configured (e.g. pure unit/store validation), reject any absolute path.
  if (pathMod.isAbsolute(trimmed)) {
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
  const copyright = cleanString(input.copyright, 200);
  const lyrics = typeof input.lyrics === 'string' ? input.lyrics.slice(0, 50000) : '';
  const id = cleanString(input.id, 100);
  return { ok: true, value: { id, title, author, copyright, lyrics } };
}

function validateCollection(input) {
  if (!isPlainObject(input)) return { ok: false, error: 'Collection payload must be an object.' };
  const name = cleanString(input.name, 100);
  if (!name) return { ok: false, error: 'Collection name is required.' };
  const id = cleanString(input.id, 100);
  const kind = input.kind === 'system' ? 'system' : 'user';
  const rawIds = Array.isArray(input.songIds) ? input.songIds : [];
  const songIds = Array.from(new Set(rawIds.map((x) => cleanString(x, 100)).filter(Boolean))).slice(0, 5000);
  return { ok: true, value: { id, name, kind, songIds } };
}

function validateTheme(input, options = {}) {
  if (!isPlainObject(input)) return { ok: false, error: 'Theme payload must be an object.' };
  const name = cleanString(input.name, 100);
  if (!name) return { ok: false, error: 'Theme name is required.' };
  const id = cleanString(input.id, 100);
  const category = ALLOWED_THEME_CATEGORY.has(input.category) ? input.category : 'all';
  const bgColor = cleanColor(input.bgColor, '#0b1020');
  const rawGradient = typeof input.bgGradient === 'string' ? input.bgGradient.trim().slice(0, 300) : '';
  const bgGradient = rawGradient && GRADIENT_RE.test(rawGradient) ? rawGradient : '';
  const bgCheck = validateMediaPath(input.bgImage, options);
  if (!bgCheck.ok) return { ok: false, error: `Invalid theme bgImage: ${bgCheck.error}` };
  const bgImage = bgCheck.value;
  const bgVideoCheck = validateMediaPath(input.bgVideo, options);
  if (!bgVideoCheck.ok) return { ok: false, error: `Invalid theme bgVideo: ${bgVideoCheck.error}` };
  const bgVideo = bgVideoCheck.value;
  const fontFamily = cleanString(input.fontFamily, 120) || 'Segoe UI, Arial, sans-serif';
  const fontSize = clampNumber(input.fontSize, 16, 140, 54);
  const fontColor = cleanColor(input.fontColor, '#ffffff');
  const textShadow = Boolean(input.textShadow);
  const align = ALLOWED_ALIGN.has(input.align) ? input.align : 'center';
  const verticalAlign = ALLOWED_VALIGN.has(input.verticalAlign) ? input.verticalAlign : 'middle';
  const padding = clampNumber(input.padding, 0, 160, 40);

  return {
    ok: true,
    value: {
      id,
      name,
      category,
      bgColor,
      bgGradient,
      bgImage,
      bgVideo,
      fontFamily,
      fontSize,
      fontColor,
      textShadow,
      align,
      verticalAlign,
      padding,
    },
  };
}

function validatePresentation(input) {
  if (!isPlainObject(input)) return { ok: false, error: 'Presentation payload must be an object.' };
  const title = cleanString(input.title, 200);
  if (!title) return { ok: false, error: 'Presentation title is required.' };
  const id = cleanString(input.id, 100);
  const rawSlides = Array.isArray(input.slides) ? input.slides : [];
  const slides = rawSlides.slice(0, 200).map((s, idx) => {
    const obj = isPlainObject(s) ? s : {};
    const text = typeof (isPlainObject(s) ? s.text : s) === 'string'
      ? (isPlainObject(s) ? s.text : s).slice(0, 5000)
      : '';
    const mediaPath = typeof obj.mediaPath === 'string' ? obj.mediaPath.trim().slice(0, 512) : '';
    const mediaType = obj.mediaType === 'video' || obj.mediaType === 'image' ? obj.mediaType : '';
    const durationSec = clampNumber(obj.durationSec, 0, 3600, 5);
    const autoAdvance = Boolean(obj.autoAdvance);
    const lowerThird = Boolean(obj.lowerThird);
    const bgColor = typeof obj.bgColor === 'string' && COLOR_RE.test(obj.bgColor.trim()) ? obj.bgColor.trim() : '';
    return {
      label: cleanString(obj.label, 80) || `Slide ${idx + 1}`,
      text,
      mediaPath,
      mediaType,
      durationSec,
      autoAdvance,
      lowerThird,
      bgColor,
    };
  });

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
  const value = { cmd, code };
  if (cmd === 'goLive' && parsed.itemIndex !== undefined && parsed.itemIndex !== null) {
    const itemIndex = Number(parsed.itemIndex);
    const slideIndex = parsed.slideIndex === undefined || parsed.slideIndex === null ? 0 : Number(parsed.slideIndex);
    if (!Number.isInteger(itemIndex) || itemIndex < 0) {
      return { ok: false, error: 'itemIndex must be a non-negative integer.' };
    }
    if (!Number.isInteger(slideIndex) || slideIndex < 0) {
      return { ok: false, error: 'slideIndex must be a non-negative integer.' };
    }
    value.itemIndex = itemIndex;
    value.slideIndex = slideIndex;
  }
  if (cmd === 'jumpToMark') {
    const markId = cleanString(parsed.markId || parsed.id, 64);
    if (!markId) {
      return { ok: false, error: 'markId is required for jumpToMark.' };
    }
    value.markId = markId;
    if (typeof parsed.videoId === 'string' && parsed.videoId.trim()) {
      value.videoId = cleanString(parsed.videoId, 512);
    }
  }
  return { ok: true, value };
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
  validateCollection,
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
