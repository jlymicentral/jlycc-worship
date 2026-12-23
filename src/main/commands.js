'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { parseLyrics } = require('../core/lyrics');
const { parseReference, formatReference, lookupVerses } = require('../core/scripture');
const { normalizeScheduleItem, serializeSchedule, parseSchedule } = require('../core/schedule');
const { DEFAULT_THEMES } = require('../core/defaults');
const { cloneDefaultMidiMap, validateMidiMap } = require('../core/midi');
const {
  isPlainObject,
  cleanString,
  resolveSafePath,
  validateMediaPath,
  validateSong,
  validateTheme,
  validateAlert,
  validateCountdown,
  validateSongsImport,
  validateReorder,
  validateGoto,
  validateBootstrap,
  validateConnectorPull,
} = require('../core/validate');
const {
  computeVideoKey,
  validateMarkInput,
  addMark: addMarkPure,
  updateMark: updateMarkPure,
  deleteMark: deleteMarkPure,
  setLoop: setLoopPure,
  sanitizeMarkName,
} = require('../core/video-marks');
const { createJlyccConnector, validateConnectorBaseUrl } = require('../connectors/jlycc-app');
const { formatRemaining, derivePresenterState } = require('../core/presenter-share');

const MAX_SCHEDULE_BYTES = 2 * 1024 * 1024; // 2 MB
const MAX_SONG_FILE_BYTES = 256 * 1024; // 256 KB
const MAX_SONGS_IMPORT_FILES = 500;

const O_NOFOLLOW = fs.constants.O_NOFOLLOW || 0;

function readFileNoFollow(filePath, maxBytes, tooLargeError = 'File exceeds size limit.') {
  let fd;
  try {
    fd = fs.openSync(filePath, fs.constants.O_RDONLY | O_NOFOLLOW);
  } catch (err) {
    if (err && err.code === 'ELOOP') throw new Error('Symlinks are not allowed.');
    if (err && err.code === 'ENOENT') throw new Error('File not found.');
    throw new Error('Invalid file.');
  }
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) {
      throw new Error('Invalid file.');
    }
    if (stat.size > maxBytes) {
      throw new Error(tooLargeError);
    }
    return fs.readFileSync(fd, 'utf8');
  } finally {
    fs.closeSync(fd);
  }
}

function writeFileNoFollow(filePath, content) {
  let fd;
  try {
    fd = fs.openSync(filePath, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_TRUNC | O_NOFOLLOW, 0o600);
  } catch (err) {
    if (err && err.code === 'ELOOP') throw new Error('Symlinks are not allowed.');
    throw err;
  }
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) {
      throw new Error('Invalid target file.');
    }
    const buf = Buffer.from(content, 'utf8');
    let offset = 0;
    while (offset < buf.length) {
      offset += fs.writeSync(fd, buf, offset, buf.length - offset);
    }
  } finally {
    fs.closeSync(fd);
  }
}

const REST_ALLOWED_SETTINGS_KEYS = new Set([
  'themeMode',
  'layoutMode',
  'accentColor',
  'activeThemeId',
  'wsPort',
  'midiEnabled',
  'jlyccBaseUrl',
]);

const ALLOWED_LAYOUT_MODES = new Set(['split', 'combined', 'live-resource']);
const ACCENT_HEX_RE = /^#[0-9a-fA-F]{6}$/;

const SENSITIVE_SETTINGS_KEYS = new Set([
  'apiAllowLan',
  'apiEnabled',
  'apiPort',
  'wsAllowLan',
  'wsPreferredInterface',
  'wsEnabled',
  'pairingCode',
  'jlyccToken',
]);

/**
 * Parse a batch lyrics text string into song objects.
 * Songs are separated by a line containing only `---` (or `===`).
 * Optional header lines at the start of each block: `Title: ...` / `Author: ...`.
 * Otherwise the first non-empty line becomes the song title.
 */
function parseBatchSongsText(rawText) {
  const normalized = String(rawText || '').replace(/\r\n?/g, '\n').trim();
  if (!normalized) return [];

  const blocks = normalized
    .split(/\n[ \t]*(?:---+|===+)[ \t]*\n/)
    .map((b) => b.trim())
    .filter(Boolean);

  const songs = [];
  for (const block of blocks) {
    const lines = block.split('\n');
    let title = '';
    let author = '';
    let bodyStart = 0;

    while (bodyStart < lines.length) {
      const line = lines[bodyStart].trim();
      if (!line) {
        bodyStart += 1;
        continue;
      }
      const titleMatch = line.match(/^title\s*:\s*(.+)$/i);
      const authorMatch = line.match(/^author\s*:\s*(.+)$/i);
      if (titleMatch && !title) {
        title = titleMatch[1].trim();
        bodyStart += 1;
        continue;
      }
      if (authorMatch && !author) {
        author = authorMatch[1].trim();
        bodyStart += 1;
        continue;
      }
      break;
    }

    const bodyLines = lines.slice(bodyStart);
    if (!title) {
      const firstIdx = bodyLines.findIndex((l) => l.trim().length > 0);
      if (firstIdx !== -1) {
        title = bodyLines[firstIdx].trim();
        bodyLines.splice(firstIdx, 1);
      }
    }

    const lyrics = bodyLines.join('\n').trim();
    if (title) {
      songs.push({ title: title.slice(0, 200), author: author.slice(0, 200), lyrics });
    }
  }
  return songs;
}

/**
 * Single source of truth for all My Worship actions.
 * UI IPC, WebSocket control server, and REST API server all delegate here.
 */
function createCommands({
  store,
  presState,
  getBible = () => null,
  listBibles = () => [],
  getDisplays = () => [],
  setOutputDisplay = () => ({ ok: true }),
  getFileUrl = (p) => p || '',
  connectorSource = null,
  schedulesDir = null,
  mediaDir = null,
  approvedSongsRoots = null,
  getApprovedSongsRoots = null,
  onVideoSeek = null,
  getShareBaseUrl = () => 'http://127.0.0.1:8785',
  onShareChanged = () => {},
  shareClock = () => Date.now(),
}) {
  function resolveVideoInfo(videoId) {
    const raw = cleanString(videoId, 512);
    const mediaList = typeof store.listMedia === 'function' ? store.listMedia() : [];
    let filePath = '';
    let resolvedId = raw;

    if (raw) {
      const byId = mediaList.find((m) => m.id === raw);
      if (byId && byId.filePath) {
        filePath = byId.filePath;
        resolvedId = byId.id;
      } else {
        filePath = raw;
      }
    } else {
      const snap = presState.getSnapshot();
      const slide = (snap.liveSlide && snap.liveSlide.mediaType === 'video' && snap.liveSlide)
        || (snap.previewSlide && snap.previewSlide.mediaType === 'video' && snap.previewSlide)
        || null;
      if (slide && slide.mediaPath) {
        resolvedId = slide.mediaPath;
        const byId = mediaList.find((m) => m.id === slide.mediaPath);
        filePath = byId && byId.filePath ? byId.filePath : slide.mediaPath;
      }
    }

    let size = null;
    let mtimeMs = null;
    if (filePath) {
      let statPath = filePath;
      if (mediaDir && !path.isAbsolute(filePath)) {
        try {
          statPath = resolveSafePath(mediaDir, filePath, { allowMissing: false });
        } catch {
          statPath = filePath;
        }
      }
      try {
        const st = fs.statSync(statPath);
        if (st.isFile()) {
          size = st.size;
          mtimeMs = st.mtimeMs;
          filePath = statPath;
        }
      } catch {
        // Fallback to path only
      }
    }

    const videoKey = computeVideoKey({ filePath, size, mtimeMs, fallbackId: resolvedId });
    return { videoId: resolvedId, videoKey, filePath };
  }

  function getVideoMarksForSlide(slide) {
    if (!slide || slide.mediaType !== 'video' || !slide.mediaPath) return null;
    if (typeof store.getVideoMarks !== 'function') return null;
    const info = resolveVideoInfo(slide.mediaPath);
    if (!info.videoKey) return null;
    return { ...store.getVideoMarks(info.videoKey, info.filePath), videoId: info.videoId };
  }

  function getMediaIds() {
    if (typeof store.listMedia !== 'function') return new Set();
    return new Set(store.listMedia().map((m) => m.id));
  }

  function resolveMediaUrl(rawValue) {
    if (!rawValue || typeof rawValue !== 'string' || !rawValue.trim()) return '';
    const trimmed = rawValue.trim();
    const mediaList = typeof store.listMedia === 'function' ? store.listMedia() : [];
    const byId = mediaList.find((m) => m.id === trimmed);
    if (byId && byId.filePath) {
      if (mediaDir) {
        try {
          return getFileUrl(resolveSafePath(mediaDir, byId.filePath, { allowMissing: false }));
        } catch {
          return '';
        }
      }
      return getFileUrl(byId.filePath);
    }
    const mediaIds = new Set(mediaList.map((m) => m.id));
    const check = validateMediaPath(trimmed, { mediaDir, mediaIds, allowMissing: false });
    if (!check.ok || !check.value) return '';
    return getFileUrl(check.resolvedPath || check.value);
  }
  function getSongsRoots() {
    if (typeof getApprovedSongsRoots === 'function') {
      const list = getApprovedSongsRoots();
      return Array.isArray(list) ? list.filter(Boolean) : [];
    }
    if (Array.isArray(approvedSongsRoots)) return approvedSongsRoots.filter(Boolean);
    return [];
  }

  function resolveApprovedSongsDir(folderPath) {
    const raw = String(folderPath || '').trim();
    if (!raw) throw new Error('Songs folder path is required.');
    const roots = getSongsRoots();
    if (roots.length === 0) {
      throw new Error('Songs folder import is restricted to the userData/songs directory.');
    }
    for (const root of roots) {
      try {
        return resolveSafePath(root, raw, { allowMissing: false });
      } catch (err) {
        if (err.message === 'Symlinks are not allowed.') throw err;
      }
    }
    throw new Error('Songs folder must be inside the userData/songs directory.');
  }

  function setOutputDisplayCmd(displayId) {
    const id = displayId === null || displayId === undefined ? null : Number(displayId);
    if (id !== null && !Number.isFinite(id)) throw new Error('Invalid displayId.');
    const res = setOutputDisplay(id);
    if (res && res.ok === false) return res;
    store.updateSettings({ outputDisplayId: id });
    return { ok: true, outputDisplayId: id };
  }

  function getActiveTheme() {
    const settings = store.getSettings();
    const themes = store.listThemes();
    const found = themes.find((t) => t.id === settings.activeThemeId) || themes[0];
    return found ? { ...found, bgImageUrl: resolveMediaUrl(found.bgImage), bgVideoUrl: resolveMediaUrl(found.bgVideo) } : null;
  }

  function resolveThemeById(themeId, fallbackList, fallbackTheme) {
    if (!themeId) return fallbackTheme;
    const found = fallbackList.find((t) => t.id === themeId);
    if (!found) return fallbackTheme;
    return { ...found, bgImageUrl: resolveMediaUrl(found.bgImage), bgVideoUrl: resolveMediaUrl(found.bgVideo) };
  }

  function getThemeForItem(item, settings, themes, defaultTheme) {
    if (!item) return defaultTheme;
    if (item.type === 'song' && settings.activeSongThemeId) {
      return resolveThemeById(settings.activeSongThemeId, themes, defaultTheme);
    }
    if (item.type === 'scripture' && settings.activeScriptureThemeId) {
      return resolveThemeById(settings.activeScriptureThemeId, themes, defaultTheme);
    }
    if (item.type === 'presentation' && settings.activePresentationThemeId) {
      return resolveThemeById(settings.activePresentationThemeId, themes, defaultTheme);
    }
    return defaultTheme;
  }

  function getState() {
    const snapshot = presState.getSnapshot();
    const settings = store.getSettings();
    const themes = store.listThemes();
    const activeThemeRaw = themes.find((t) => t.id === settings.activeThemeId) || themes[0];
    const activeTheme = activeThemeRaw
      ? { ...activeThemeRaw, bgImageUrl: resolveMediaUrl(activeThemeRaw.bgImage), bgVideoUrl: resolveMediaUrl(activeThemeRaw.bgVideo) }
      : null;
    const mapSlide = (slide) => {
      if (!slide) return null;
      return {
        ...slide,
        mediaUrl: slide.mediaPath ? resolveMediaUrl(slide.mediaPath) : '',
      };
    };
    const mapItem = (item) => {
      if (!item) return null;
      return { ...item, slides: (item.slides || []).map(mapSlide) };
    };
    const previewItem = mapItem(snapshot.previewItem);
    const liveItem = mapItem(snapshot.liveItem);
    return {
      ...snapshot,
      previewItem,
      previewSlide: mapSlide(snapshot.previewSlide),
      liveItem,
      liveSlide: mapSlide(snapshot.liveSlide),
      schedule: {
        ...snapshot.schedule,
        items: snapshot.schedule.items.map(mapItem),
      },
      activeTheme,
      previewTheme: getThemeForItem(previewItem, settings, themes, activeTheme),
      liveTheme: getThemeForItem(liveItem, settings, themes, activeTheme),
      previewVideoMarks: getVideoMarksForSlide(snapshot.previewSlide),
      liveVideoMarks: getVideoMarksForSlide(snapshot.liveSlide),
      logoUrl: getFileUrl(settings.logoPath),
    };
  }

  function lookupScripture({ bibleId = 'kjv', reference = '' } = {}) {
    const cleanRef = cleanString(reference, 120);
    const bible = getBible(cleanString(bibleId, 64) || 'kjv');
    if (!bible) return { ok: false, error: 'No Bible translation loaded.' };
    const parsed = parseReference(cleanRef);
    if (!parsed.ok) return parsed;
    const found = lookupVerses(bible, parsed);
    if (!found.ok) return found;
    const formattedRef = formatReference(parsed);
    const slides = found.verses.map((v) => ({
      label: `${v.book} ${v.chapter}:${v.verse} (${bible.shortName})`,
      text: v.text,
    }));
    return {
      ok: true,
      bible: { id: bible.id, shortName: bible.shortName, name: bible.name },
      reference: formattedRef,
      verses: found.verses,
      slides,
    };
  }

  function buildScheduleItemFromInput(input, index = 0) {
    if (!isPlainObject(input)) {
      throw new Error('Schedule item must be an object.');
    }
    const type = String(input.type || '');
    if (type === 'song' && (!Array.isArray(input.slides) || input.slides.length === 0)) {
      let song = input.refId ? store.getSong(input.refId) : null;
      const lyrics = typeof input.lyrics === 'string' && input.lyrics.trim()
        ? input.lyrics
        : song ? song.lyrics : '';
      const title = cleanString(input.title, 200) || (song ? song.title : 'Untitled Song');
      const subtitle = cleanString(input.subtitle || input.author, 200) || (song ? song.author : '');
      return normalizeScheduleItem(
        {
          id: input.id,
          type: 'song',
          refId: song ? song.id : cleanString(input.refId, 100),
          title,
          subtitle,
          slides: parseLyrics(lyrics),
        },
        index
      );
    }
    if (type === 'scripture' && (!Array.isArray(input.slides) || input.slides.length === 0)) {
      const refStr = cleanString(input.reference || input.ref || input.title, 120);
      const res = lookupScripture({ bibleId: input.bibleId || 'kjv', reference: refStr });
      if (!res.ok) throw new Error(res.error);
      return normalizeScheduleItem(
        {
          id: input.id,
          type: 'scripture',
          refId: `${res.bible.id}:${res.reference}`,
          title: `${res.reference} (${res.bible.shortName})`,
          subtitle: res.bible.name,
          slides: res.slides,
        },
        index
      );
    }
    return normalizeScheduleItem(input, index, {
      mediaDir,
      mediaIds: getMediaIds(),
      allowMissing: false,
    });
  }

  function importSongsFromFolder(folderPath) {
    const rawDir = String(folderPath || '').trim();
    if (!rawDir) return { imported: [], skipped: [] };
    const safeDir = resolveApprovedSongsDir(rawDir);
    const dirStat = fs.lstatSync(safeDir);
    if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) {
      throw new Error('Songs folder not found.');
    }
    const existingTitles = new Set(store.listSongs().map((s) => s.title.trim().toLowerCase()));
    const imported = [];
    const skipped = [];
    const entries = fs.readdirSync(safeDir).sort();
    let processed = 0;
    for (const file of entries) {
      if (processed >= MAX_SONGS_IMPORT_FILES) break;
      if (!/\.(txt|md)$/i.test(file)) continue;
      let fullPath;
      try {
        fullPath = resolveSafePath(safeDir, path.join(safeDir, file), { ext: ['.txt', '.md'], allowMissing: false });
      } catch {
        skipped.push(file);
        continue;
      }
      let lyrics;
      try {
        lyrics = readFileNoFollow(fullPath, MAX_SONG_FILE_BYTES, 'Song file exceeds 256 KB limit.').trim();
      } catch {
        skipped.push(file);
        continue;
      }
      processed += 1;
      const title = path.basename(file, path.extname(file)).trim();
      if (existingTitles.has(title.toLowerCase())) {
        skipped.push(title);
        continue;
      }
      const saved = store.saveSong({ title, author: '', lyrics });
      existingTitles.add(title.toLowerCase());
      imported.push(saved);
    }
    return { imported, skipped };
  }

  return {
    // State & Bibles
    getState,
    listBibles,
    lookupScripture,

    // Songs
    listSongs: (query = '') => store.listSongs(cleanString(query, 200)),
    getSong: (id) => store.getSong(cleanString(id, 100)),
    saveSong: (input) => {
      const res = validateSong(input);
      if (!res.ok) throw new Error(res.error);
      return store.saveSong(res.value);
    },
    deleteSong: (id) => store.deleteSong(cleanString(id, 100)),
    listCollections: () => (typeof store.listCollections === 'function' ? store.listCollections() : []),
    saveCollection: (input) => store.saveCollection(input),
    deleteCollection: (id) => store.deleteCollection(cleanString(id, 100)),
    parseLyrics: (text) => parseLyrics(typeof text === 'string' ? text : ''),
    importSongs(payload) {
      const res = validateSongsImport(payload);
      if (!res.ok) throw new Error(res.error);
      const list = res.value.songs ? res.value.songs : parseBatchSongsText(res.value.text);
      if (list.length === 0) throw new Error('No songs found in import payload.');
      const imported = list.map((song) => store.saveSong(song));
      return { ok: true, count: imported.length, songs: imported };
    },

    // Themes
    listThemes: () => store.listThemes().map((t) => ({ ...t, bgImageUrl: resolveMediaUrl(t.bgImage), bgVideoUrl: resolveMediaUrl(t.bgVideo) })),
    saveTheme: (input) => {
      const res = validateTheme(input, { mediaDir, mediaIds: getMediaIds(), allowMissing: false });
      if (!res.ok) throw new Error(res.error);
      const saved = store.saveTheme(res.value);
      return { ...saved, bgImageUrl: resolveMediaUrl(saved.bgImage) };
    },
    deleteTheme: (id) => store.deleteTheme(cleanString(id, 100)),

    // Schedule
    getSchedule: () => presState.getSnapshot().schedule,
    setSchedule(input) {
      if (!isPlainObject(input)) throw new Error('Schedule payload must be an object.');
      const title = cleanString(input.title, 120) || 'Sunday Service';
      const rawItems = Array.isArray(input.items) ? input.items : [];
      const items = rawItems.map((it, idx) => buildScheduleItemFromInput(it, idx));
      // Never accept filePath from setSchedule (REST/MCP/WS callers);
      // only save/open dialogs and openScheduleFromPath set schedule.filePath.
      presState.setSchedule({ title, items }, '');
      return presState.getSnapshot().schedule;
    },
    addScheduleItem(input) {
      const idx = presState.getSnapshot().schedule.items.length;
      const item = buildScheduleItemFromInput(input, idx);
      presState.addScheduleItem(item);
      return { ok: true, item, index: idx, schedule: presState.getSnapshot().schedule };
    },
    removeScheduleItem(index) {
      const idx = Number(index);
      const len = presState.getSnapshot().schedule.items.length;
      if (!Number.isInteger(idx) || idx < 0 || idx >= len) {
        throw new Error(`Schedule item index out of range: ${index}.`);
      }
      presState.removeScheduleItem(idx);
      return { ok: true, schedule: presState.getSnapshot().schedule };
    },
    reorderSchedule(input) {
      const res = validateReorder(input);
      if (!res.ok) throw new Error(res.error);
      const len = presState.getSnapshot().schedule.items.length;
      if (res.value.fromIndex >= len || res.value.toIndex >= len) {
        throw new Error('Reorder indices out of range.');
      }
      presState.moveScheduleItem(res.value.fromIndex, res.value.toIndex);
      return { ok: true, schedule: presState.getSnapshot().schedule };
    },
    saveScheduleToPath(filePath, { trusted = false } = {}) {
      const target = String(filePath || '').trim() || presState.getSnapshot().schedule.filePath;
      if (!target) throw new Error('filePath is required.');
      const withExt = target.toLowerCase().endsWith('.jlyw') ? target : `${target}.jlyw`;
      let finalPath;
      let rootReal = null;
      if (trusted) {
        finalPath = path.resolve(withExt);
      } else {
        if (!schedulesDir) {
          throw new Error('Schedules directory is not configured.');
        }
        fs.mkdirSync(schedulesDir, { recursive: true });
        rootReal = fs.realpathSync(path.resolve(schedulesDir));
        finalPath = resolveSafePath(schedulesDir, withExt, { ext: '.jlyw', allowMissing: true });
      }
      const content = serializeSchedule(presState.getSnapshot().schedule);
      if (Buffer.byteLength(content, 'utf8') > MAX_SCHEDULE_BYTES) {
        throw new Error('Schedule exceeds 2 MB size limit.');
      }
      fs.mkdirSync(path.dirname(finalPath), { recursive: true });
      writeFileNoFollow(finalPath, content);
      presState.setScheduleMeta({ filePath: finalPath });
      return {
        ok: true,
        filePath: trusted ? finalPath : path.relative(rootReal, finalPath),
      };
    },
    openScheduleFromPath(filePath, { trusted = false } = {}) {
      const target = String(filePath || '').trim();
      if (!target) throw new Error('filePath is required.');
      let finalPath;
      if (trusted) {
        finalPath = path.resolve(target);
        const ext = path.extname(finalPath).toLowerCase();
        if (ext !== '.jlyw' && ext !== '.json') {
          throw new Error('Invalid file extension. Allowed: .jlyw, .json.');
        }
      } else {
        if (!schedulesDir) {
          throw new Error('Schedules directory is not configured.');
        }
        finalPath = resolveSafePath(schedulesDir, target, { ext: '.jlyw', allowMissing: false });
      }
      const raw = readFileNoFollow(finalPath, MAX_SCHEDULE_BYTES, 'Schedule file exceeds 2 MB limit.');
      const droppedMedia = [];
      let schedule;
      try {
        schedule = parseSchedule(raw, {
          mediaDir,
          mediaIds: getMediaIds(),
          onInvalidMedia: 'drop',
          droppedMedia,
        });
      } catch {
        throw new Error('Invalid schedule file.');
      }
      presState.setSchedule(schedule, finalPath);
      const warnings = [];
      if (droppedMedia.length > 0) {
        warnings.push(`Dropped ${droppedMedia.length} slide media reference(s) outside userData/media.`);
      }
      return { ok: true, filePath: finalPath, schedule, warnings };
    },

    // Video marks & loop (shared module src/core/video-marks.js)
    listMarks(videoId = '') {
      const info = resolveVideoInfo(videoId);
      if (!info.videoKey) return { ok: true, videoId: '', videoKey: '', duration: 0, marks: [], loopStart: null, loopEnd: null, loopOn: false, startOffset: null };
      const data = store.getVideoMarks(info.videoKey, info.filePath);
      return { ok: true, videoId: info.videoId, ...data };
    },
    addMark(input) {
      if (!isPlainObject(input)) throw new Error('Mark payload must be an object.');
      const info = resolveVideoInfo(input.videoId);
      if (!info.videoKey) throw new Error('videoId or active video slide is required.');
      const current = store.getVideoMarks(info.videoKey, info.filePath);
      const duration = Number.isFinite(Number(input.duration)) && Number(input.duration) > 0
        ? Number(input.duration)
        : (Number(current.duration) || 0);
      const check = validateMarkInput(input, duration);
      if (!check.ok) throw new Error(check.error);
      const res = addMarkPure(current, {
        time: check.value.time,
        name: check.value.name || undefined,
      }, duration);
      if (!res.ok) throw new Error(res.error);
      const saved = store.saveVideoMarks(info.videoKey, {
        filePath: info.filePath,
        duration,
        ...res.data,
      });
      return { ok: true, videoId: info.videoId, mark: res.mark, ...saved };
    },
    updateMark(input) {
      if (!isPlainObject(input)) throw new Error('Mark update payload must be an object.');
      const info = resolveVideoInfo(input.videoId);
      if (!info.videoKey) throw new Error('videoId or active video slide is required.');
      const id = cleanString(input.id, 64);
      if (!id) throw new Error('Mark id is required.');
      const current = store.getVideoMarks(info.videoKey, info.filePath);
      const duration = Number.isFinite(Number(input.duration)) && Number(input.duration) > 0
        ? Number(input.duration)
        : (Number(current.duration) || 0);
      const patch = {};
      if (input.time !== undefined) {
        const check = validateMarkInput({ time: input.time, name: input.name }, duration);
        if (!check.ok) throw new Error(check.error);
        patch.time = check.value.time;
      }
      if (input.name !== undefined) {
        if (typeof input.name !== 'string') throw new Error('Mark name must be a string.');
        if (input.name.trim().length > 40) throw new Error('Mark name must be <= 40 characters.');
        patch.name = sanitizeMarkName(input.name, 'Mark');
      }
      const res = updateMarkPure(current, id, patch, duration);
      if (!res.ok) throw new Error(res.error);
      const saved = store.saveVideoMarks(info.videoKey, {
        filePath: info.filePath,
        duration,
        ...res.data,
      });
      return { ok: true, videoId: info.videoId, mark: res.mark, ...saved };
    },
    deleteMark(input) {
      const videoId = isPlainObject(input) ? input.videoId : '';
      const id = cleanString(isPlainObject(input) ? input.id : input, 64);
      if (!id) throw new Error('Mark id is required.');
      const info = resolveVideoInfo(videoId);
      if (!info.videoKey) throw new Error('videoId or active video slide is required.');
      const current = store.getVideoMarks(info.videoKey, info.filePath);
      const res = deleteMarkPure(current, id);
      if (!res.ok) throw new Error(res.error);
      const saved = store.saveVideoMarks(info.videoKey, {
        filePath: info.filePath,
        duration: Number(current.duration) || 0,
        ...res.data,
      });
      return { ok: true, videoId: info.videoId, ...saved };
    },
    setLoop(input) {
      if (!isPlainObject(input)) throw new Error('Loop payload must be an object.');
      const info = resolveVideoInfo(input.videoId);
      if (!info.videoKey) throw new Error('videoId or active video slide is required.');
      const current = store.getVideoMarks(info.videoKey, info.filePath);
      const duration = Number.isFinite(Number(input.duration)) && Number(input.duration) > 0
        ? Number(input.duration)
        : (Number(current.duration) || 0);
      const res = setLoopPure(current, input, duration);
      if (!res.ok) throw new Error(res.error);
      const saved = store.saveVideoMarks(info.videoKey, {
        filePath: info.filePath,
        duration,
        ...res.data,
      });
      return { ok: true, videoId: info.videoId, ...saved };
    },
    jumpToMark(input) {
      if (!isPlainObject(input)) throw new Error('jumpToMark payload must be an object.');
      const info = resolveVideoInfo(input.videoId);
      if (!info.videoKey) throw new Error('videoId or active video slide is required.');
      const id = cleanString(input.id || input.markId, 64);
      if (!id) throw new Error('Mark id is required.');
      const current = store.getVideoMarks(info.videoKey, info.filePath);
      const mark = current.marks.find((m) => m.id === id);
      if (!mark) throw new Error(`Mark not found: ${id}`);
      const target = input.target === 'preview' ? 'preview' : 'live';
      if (typeof onVideoSeek === 'function') {
        onVideoSeek({ videoId: info.videoId, videoKey: info.videoKey, time: mark.time, target, markId: mark.id });
      }
      return { ok: true, videoId: info.videoId, target, mark, time: mark.time };
    },

    // Live control
    previewItem(input) {
      if (!isPlainObject(input)) throw new Error('Preview payload must be an object.');
      const itemIndex = Number(input.itemIndex);
      const slideIndex = input.slideIndex === undefined ? 0 : Number(input.slideIndex);
      const items = presState.getSnapshot().schedule.items;
      if (!Number.isInteger(itemIndex) || itemIndex < 0 || itemIndex >= items.length) {
        throw new Error(`itemIndex ${input.itemIndex} out of range.`);
      }
      const slideCount = (items[itemIndex].slides || []).length;
      const safeSlide = Number.isInteger(slideIndex) && slideIndex >= 0
        ? Math.min(slideIndex, Math.max(0, slideCount - 1))
        : 0;
      presState.selectPreviewItem(itemIndex, safeSlide);
      return { ok: true, state: getState() };
    },
    previewSlide(index) {
      const idx = Number(index);
      const previewItem = presState.getSnapshot().previewItem;
      const len = previewItem ? (previewItem.slides || []).length : 0;
      if (!Number.isInteger(idx) || idx < 0 || (len > 0 && idx >= len)) {
        throw new Error(`slideIndex ${index} out of range.`);
      }
      presState.selectPreviewSlide(idx);
      return { ok: true, state: getState() };
    },
    liveSlide(index) {
      const idx = Number(index);
      const liveItem = presState.getSnapshot().liveItem;
      const len = liveItem ? (liveItem.slides || []).length : 0;
      if (!Number.isInteger(idx) || idx < 0 || (len > 0 && idx >= len)) {
        throw new Error(`slideIndex ${index} out of range.`);
      }
      presState.setLiveSlide(idx);
      return { ok: true, state: getState() };
    },
    liveCommand(cmd) {
      const clean = cleanString(cmd, 32);
      const ok = presState.handleCommand(clean);
      if (!ok) return { ok: false, error: `Unknown command: ${clean}` };
      return { ok: true, cmd: clean, state: getState() };
    },
    runMidiAction(action, midiMap = null) {
      const clean = cleanString(action, 64);
      if (!clean) return { ok: false, action: null };
      const map = midiMap && typeof midiMap === 'object' ? midiMap : (store.getSettings().midiMap || cloneDefaultMidiMap());

      const alertMatch = clean.match(/^alert\((\d+)\)$/);
      if (alertMatch) {
        const text = (map.alertPresets && map.alertPresets[alertMatch[1]]) || '';
        const res = validateAlert({ text });
        if (!res.ok) throw new Error(res.error);
        if (!res.value.text) presState.clearAlert();
        else presState.setAlert(res.value.text);
        return { ok: true, action: clean, alertText: getState().alertText, state: getState() };
      }
      const timerMatch = clean.match(/^timer\((\d+)\)$/);
      if (timerMatch) {
        const preset = (map.timerPresets && map.timerPresets[timerMatch[1]]) || { minutes: 5, label: '' };
        const res = validateCountdown(preset);
        if (!res.ok) throw new Error(res.error);
        if (res.value.minutes <= 0) presState.clearCountdown();
        else presState.startCountdown(res.value);
        return { ok: true, action: clean, countdown: getState().countdown, state: getState() };
      }
      const ok = presState.handleCommand(clean);
      if (!ok) return { ok: false, action: clean, error: `Unknown command: ${clean}` };
      return { ok: true, action: clean, cmd: clean, state: getState() };
    },
    goLive(input) {
      if (input === undefined || input === null) {
        presState.goLive();
        return { ok: true, state: getState() };
      }
      const res = validateGoto(input);
      if (!res.ok) throw new Error(res.error);
      const len = presState.getSnapshot().schedule.items.length;
      if (res.value.itemIndex >= len) {
        throw new Error(`itemIndex ${res.value.itemIndex} out of range (${len} items).`);
      }
      presState.goLive(res.value.itemIndex, res.value.slideIndex);
      return { ok: true, state: getState() };
    },
    setAlert(payload) {
      const res = validateAlert(payload);
      if (!res.ok) throw new Error(res.error);
      if (!res.value.text) presState.clearAlert();
      else presState.setAlert(res.value.text);
      return { ok: true, alertText: getState().alertText, state: getState() };
    },
    startTimer(payload) {
      const res = validateCountdown(payload);
      if (!res.ok) throw new Error(res.error);
      if (res.value.minutes <= 0) presState.clearCountdown();
      else presState.startCountdown(res.value);
      return { ok: true, countdown: getState().countdown, state: getState() };
    },

    // Settings & displays
    getSettings() {
      const s = store.getSettings();
      // Never leak raw connector token or pairing code over API reads.
      return {
        ...s,
        pairingCode: s.pairingCode ? '***' : '',
        pairingCodeSet: Boolean(s.pairingCode),
        jlyccToken: s.jlyccToken ? '***' : '',
        jlyccTokenSet: Boolean(s.jlyccToken),
      };
    },
    updateSettings(patch, { allowSensitive = false } = {}) {
      if (!isPlainObject(patch)) throw new Error('Settings patch must be an object.');
      const clean = {};

      for (const key of Object.keys(patch)) {
        if (!allowSensitive && !REST_ALLOWED_SETTINGS_KEYS.has(key)) {
          if (SENSITIVE_SETTINGS_KEYS.has(key)) {
            throw new Error(`Setting "${key}" cannot be changed via REST API.`);
          }
          throw new Error(`Unknown or disallowed setting "${key}".`);
        }
      }

      // Dark-only UI: always ignore/migrate "light" to "dark"
      if (patch.themeMode !== undefined) clean.themeMode = 'dark';
      if (ALLOWED_LAYOUT_MODES.has(patch.layoutMode)) clean.layoutMode = patch.layoutMode;
      if (typeof patch.accentColor === 'string' && ACCENT_HEX_RE.test(patch.accentColor.trim())) {
        clean.accentColor = patch.accentColor.trim();
      }
      if (typeof patch.activeThemeId === 'string') clean.activeThemeId = cleanString(patch.activeThemeId, 100);
      if (typeof patch.wsPort === 'number' || typeof patch.wsPort === 'string') {
        const p = Number.parseInt(patch.wsPort, 10);
        if (Number.isInteger(p) && p >= 1024 && p <= 65535) clean.wsPort = p;
      }
      if (typeof patch.midiEnabled === 'boolean') clean.midiEnabled = patch.midiEnabled;
      if (typeof patch.jlyccBaseUrl === 'string') {
        const urlCheck = validateConnectorBaseUrl(patch.jlyccBaseUrl);
        if (!urlCheck.ok) throw new Error(urlCheck.error);
        clean.jlyccBaseUrl = urlCheck.value;
      }

      if (allowSensitive) {
        if (typeof patch.activeSongThemeId === 'string') clean.activeSongThemeId = cleanString(patch.activeSongThemeId, 100);
        if (typeof patch.activeScriptureThemeId === 'string') clean.activeScriptureThemeId = cleanString(patch.activeScriptureThemeId, 100);
        if (typeof patch.activePresentationThemeId === 'string') clean.activePresentationThemeId = cleanString(patch.activePresentationThemeId, 100);
        if (typeof patch.autoExpandOnDrag === 'boolean') clean.autoExpandOnDrag = patch.autoExpandOnDrag;
        if (isPlainObject(patch.panelLayout)) clean.panelLayout = patch.panelLayout;
        if (isPlainObject(patch.viewModes)) clean.viewModes = patch.viewModes;
        if (isPlainObject(patch.ewSettings)) clean.ewSettings = patch.ewSettings;
        if (isPlainObject(patch.listenSettings)) {
          const ls = patch.listenSettings;
          const engine = ls.engine === 'google' ? 'google' : 'whisper';
          const model = ls.model === 'tiny' || ls.model === 'small' ? ls.model : 'base';
          const language = ls.language === 'en' || ls.language === 'tl' ? ls.language : 'both';
          const rawThresh = Number(ls.confidenceThreshold);
          const confidenceThreshold = Number.isFinite(rawThresh)
            ? Math.min(0.95, Math.max(0.3, Math.round(rawThresh * 100) / 100))
            : 0.65;
          const rawTimeout = Number.parseInt(ls.popupTimeoutSec, 10);
          const popupTimeoutSec = Number.isInteger(rawTimeout)
            ? Math.min(60, Math.max(5, rawTimeout))
            : 20;
          clean.listenSettings = {
            engine,
            model,
            micDeviceId: cleanString(ls.micDeviceId, 200),
            confidenceThreshold,
            popupTimeoutSec,
            language,
            alwaysAsk: true, // Fixed invariant: no auto mode
            saveTranscriptLog: Boolean(ls.saveTranscriptLog),
          };
        }
        if (Array.isArray(patch.alertHistory)) {
          clean.alertHistory = patch.alertHistory
            .filter((x) => typeof x === 'string' && x.trim())
            .map((x) => x.trim().slice(0, 300))
            .slice(0, 20);
        }
        if (typeof patch.wsEnabled === 'boolean') clean.wsEnabled = patch.wsEnabled;
        if (typeof patch.wsAllowLan === 'boolean') clean.wsAllowLan = patch.wsAllowLan;
        if (typeof patch.wsPreferredInterface === 'string') {
          clean.wsPreferredInterface = cleanString(patch.wsPreferredInterface, 100);
        }
        if (typeof patch.pairingCode === 'string') {
          const c = cleanString(patch.pairingCode, 20);
          if (!/^\d{6,20}$/.test(c)) {
            throw new Error('Pairing code must be at least 6 digits.');
          }
          clean.pairingCode = c;
        }
        if (typeof patch.apiEnabled === 'boolean') clean.apiEnabled = patch.apiEnabled;
        if (typeof patch.apiAllowLan === 'boolean') clean.apiAllowLan = patch.apiAllowLan;
        if (typeof patch.apiPort === 'number' || typeof patch.apiPort === 'string') {
          const p = Number.parseInt(patch.apiPort, 10);
          if (Number.isInteger(p) && p >= 1024 && p <= 65535) clean.apiPort = p;
        }
        if (typeof patch.jlyccToken === 'string' && patch.jlyccToken !== '***') {
          clean.jlyccToken = patch.jlyccToken.trim().slice(0, 500);
        }
      }
      return store.updateSettings(clean);
    },
    getDisplays: () => getDisplays(),
    setOutputDisplay: setOutputDisplayCmd,

    // MIDI map
    getMidiMap() {
      const s = store.getSettings();
      return s.midiMap && typeof s.midiMap === 'object' ? s.midiMap : cloneDefaultMidiMap();
    },
    setMidiMap(input) {
      const res = validateMidiMap(input);
      if (!res.ok) throw new Error(res.error);
      store.updateSettings({ midiMap: res.value });
      return { ok: true, midiMap: res.value };
    },

    // Idempotent setup bootstrap
    bootstrap(input) {
      const res = validateBootstrap(input);
      if (!res.ok) throw new Error(res.error);

      const settings = store.getSettings();
      const themes = store.listThemes();
      const changes = [];

      // 1. Default theme
      let activeThemeId = settings.activeThemeId;
      if (themes.length === 0) {
        const saved = store.saveTheme(DEFAULT_THEMES[0]);
        activeThemeId = saved.id;
        changes.push('seeded-default-theme');
      } else if (!themes.some((t) => t.id === activeThemeId)) {
        activeThemeId = themes[0].id;
        store.updateSettings({ activeThemeId });
        changes.push('selected-default-theme');
      }

      // 2. Default MIDI map
      let midiMap = settings.midiMap;
      if (!midiMap || typeof midiMap !== 'object' || !midiMap.mappings || Object.keys(midiMap.mappings).length === 0) {
        midiMap = cloneDefaultMidiMap();
        store.updateSettings({ midiMap });
        changes.push('seeded-default-midi-map');
      }

      // 3. Output display (prefer non-primary display when available)
      const displays = getDisplays();
      let outputDisplayId = settings.outputDisplayId;
      const validExisting = displays.some((d) => d.id === outputDisplayId);
      if ((!validExisting || outputDisplayId === null) && displays.length > 0) {
        const external = res.value.preferExternalDisplay ? displays.find((d) => !d.isPrimary) : null;
        const chosen = external || displays.find((d) => d.isPrimary) || displays[0];
        outputDisplayId = chosen.id;
        setOutputDisplayCmd(outputDisplayId);
        changes.push('selected-output-display');
      }

      // 4. Optional songs-folder import (deduped by title so re-running is idempotent)
      const folderResult = res.value.songsFolder
        ? importSongsFromFolder(res.value.songsFolder)
        : { imported: [], skipped: [] };
      if (folderResult.imported.length > 0) {
        changes.push(`imported-${folderResult.imported.length}-songs`);
      }

      return {
        ok: true,
        changes,
        activeThemeId,
        outputDisplayId,
        midiActionsCount: Object.keys(midiMap.mappings || {}).length,
        songsImported: folderResult.imported.length,
        songsSkipped: folderResult.skipped.length,
      };
    },

    // Read-only JLYCC App connector pull
    async pullJlycc(input) {
      const res = validateConnectorPull(input);
      if (!res.ok) throw new Error(res.error);

      const settings = store.getSettings();
      const connector = createJlyccConnector({
        baseUrl: settings.jlyccBaseUrl,
        token: settings.jlyccToken,
        source: connectorSource,
      });

      const fetched = await connector.fetchServiceSchedule(res.value.date);
      if (!fetched.ok) return fetched;

      const added = [];
      const unresolved = [];
      const scheduleItems = [];

      for (let i = 0; i < fetched.items.length; i += 1) {
        const raw = fetched.items[i];
        try {
          if (raw.type === 'song') {
            const match = store
              .listSongs()
              .find((s) => s.title.trim().toLowerCase() === raw.title.trim().toLowerCase());
            const item = buildScheduleItemFromInput(
              {
                type: 'song',
                refId: match ? match.id : '',
                title: raw.title,
                author: raw.author,
                lyrics: raw.lyrics || (match ? match.lyrics : raw.notes || ''),
              },
              i
            );
            scheduleItems.push(item);
            added.push({ type: 'song', title: item.title, matchedLibrary: Boolean(match) });
          } else if (raw.type === 'scripture') {
            const item = buildScheduleItemFromInput(
              {
                type: 'scripture',
                bibleId: res.value.bibleId,
                reference: raw.reference,
              },
              i
            );
            scheduleItems.push(item);
            added.push({ type: 'scripture', title: item.title });
          }
        } catch (err) {
          unresolved.push({ item: raw, error: err.message });
        }
      }

      if (res.value.replaceSchedule) {
        presState.setSchedule({ title: fetched.title, items: scheduleItems }, '');
      } else {
        for (const item of scheduleItems) {
          presState.addScheduleItem(item);
        }
      }

      return {
        ok: true,
        source: fetched.source,
        date: fetched.date,
        title: fetched.title,
        addedCount: added.length,
        added,
        unresolved,
        schedule: presState.getSnapshot().schedule,
      };
    },

    // Presenter share links (operator side only)
    createShare(input) {
      if (!isPlainObject(input)) throw new Error('Share payload must be an object.');
      if (typeof store.createPresenterShare !== 'function') {
        throw new Error('Presenter share storage is not configured.');
      }
      const nowMs = shareClock();
      const { share, token } = store.createPresenterShare(
        {
          label: input.label,
          collectionIds: input.collectionIds,
          itemIds: input.itemIds,
          scope: input.scope,
          requireRequest: Boolean(input.requireRequest),
        },
        { nowMs, ttlMs: input.ttlMs }
      );
      const base = String(getShareBaseUrl() || 'http://127.0.0.1:8785').replace(/\/+$/, '');
      const url = `${base}/p/${token}`;
      onShareChanged({ action: 'create', shareId: share.id });
      const { tokenHash: _omit, ...safeShare } = share;
      return {
        ok: true,
        share: {
          ...safeShare,
          presenterState: derivePresenterState(share, {
            liveItem: presState.getSnapshot().liveItem || null,
            nowMs,
          }),
          remainingText: formatRemaining(Date.parse(share.expiresAt), nowMs),
        },
        url,
        token,
      };
    },
    listShares() {
      if (typeof store.listPresenterShares !== 'function') return [];
      const nowMs = shareClock();
      const liveItem = presState.getSnapshot().liveItem || null;
      const cols = typeof store.listCollections === 'function' ? store.listCollections() : [];
      const collectionsById = new Map(cols.map((c) => [c.id, c]));
      return store.listPresenterShares().map((share) => {
        const { tokenHash: _omit, ...safeShare } = share;
        return {
          ...safeShare,
          presenterState: derivePresenterState(share, { liveItem, collectionsById, nowMs }),
          remainingText: formatRemaining(Date.parse(share.expiresAt), nowMs),
        };
      });
    },
    revokeShare(id) {
      const shareId = cleanString(id, 64);
      if (!shareId) throw new Error('Share id is required.');
      const updated = store.revokePresenterShare(shareId, { nowMs: shareClock(), reason: 'revoked' });
      if (!updated) throw new Error('Share not found.');
      onShareChanged({ action: 'revoke', shareId: updated.id });
      const { tokenHash: _omit, ...safeShare } = updated;
      return { ok: true, share: safeShare };
    },
    handoverShare(input) {
      const id = isPlainObject(input) ? cleanString(input.id, 64) : cleanString(input, 64);
      const active = isPlainObject(input) ? Boolean(input.active) : true;
      if (!id) throw new Error('Share id is required.');
      const nowMs = shareClock();
      const current = store.getPresenterShareById(id);
      if (!current) throw new Error('Share not found.');
      const updated = store.updatePresenterShare(
        id,
        {
          handoverActive: active,
          requestPending: false,
          activityEntry: { who: 'operator', what: active ? 'handed control to presenter' : 'took back control' },
        },
        { nowMs }
      );
      onShareChanged({ action: 'handover', shareId: updated.id, active });
      const { tokenHash: _omit, ...safeShare } = updated;
      return { ok: true, share: safeShare };
    },
    extendShare(id) {
      const shareId = cleanString(id, 64);
      if (!shareId) throw new Error('Share id is required.');
      const res = store.extendPresenterShare(shareId, { nowMs: shareClock() });
      if (!res.ok) return res;
      onShareChanged({ action: 'extend', shareId: res.share.id });
      const { tokenHash: _omit, ...safeShare } = res.share;
      return { ok: true, share: safeShare };
    },
  };
}

module.exports = {
  createCommands,
  parseBatchSongsText,
  resolveSafePath,
  MAX_SCHEDULE_BYTES,
  MAX_SONG_FILE_BYTES,
  MAX_SONGS_IMPORT_FILES,
  REST_ALLOWED_SETTINGS_KEYS,
  SENSITIVE_SETTINGS_KEYS,
};
