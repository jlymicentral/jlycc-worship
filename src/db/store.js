'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { DEFAULT_THEMES, STARTER_SONGS, STARTER_PRESENTATIONS, DEFAULT_SETTINGS } = require('../core/defaults');
const { migrateDarkOnlySettings } = require('../core/layout');
const { validateSong, validateCollection, validateTheme, validatePresentation, validateTokenInput } = require('../core/validate');
const { emptyMarkData, normalizeMarkData } = require('../core/video-marks');
const {
  HARD_EXPIRY_MS,
  generatePresenterToken,
  hashPresenterToken,
  verifyPresenterToken,
  sanitizeLabel,
  normalizeScope,
  isScopeEmpty,
  computeExtendExpiry,
  appendActivity,
} = require('../core/presenter-share');

const MAX_AUDIT_ROWS = 5000;

function hashToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken || '')).digest('hex');
}

function safeEqualHex(hexA, hexB) {
  if (typeof hexA !== 'string' || typeof hexB !== 'string') return false;
  const a = Buffer.from(hexA, 'hex');
  const b = Buffer.from(hexB, 'hex');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function makeId(prefix) {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

/**
 * Single SQLite persistence seam for My Worship using built-in node:sqlite.
 * shortcut: uses node:sqlite DatabaseSync (synchronous local DB); upgrade to worker/async only if song library exceeds 50k rows.
 */
function createStore(dbPath) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);

  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS songs (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      author TEXT NOT NULL DEFAULT '',
      copyright TEXT NOT NULL DEFAULT '',
      lyrics TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS collections (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'user',
      song_ids_json TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS themes (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      data_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS media (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      file_path TEXT NOT NULL,
      media_type TEXT NOT NULL,
      added_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS presentations (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      slides_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS api_tokens (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      token_hash TEXT NOT NULL,
      scope TEXT NOT NULL,
      created_at TEXT NOT NULL,
      revoked_at TEXT,
      last_used_at TEXT
    );
    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ts TEXT NOT NULL,
      token_id TEXT,
      token_name TEXT,
      scope TEXT,
      method TEXT NOT NULL,
      path TEXT NOT NULL,
      status INTEGER NOT NULL,
      summary TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS video_marks (
      video_key TEXT PRIMARY KEY,
      file_path TEXT NOT NULL DEFAULT '',
      duration REAL NOT NULL DEFAULT 0,
      data_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS presenter_shares (
      id TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      scope_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      last_seen_at TEXT,
      extended_count INTEGER NOT NULL DEFAULT 0,
      handover_active INTEGER NOT NULL DEFAULT 0,
      require_request INTEGER NOT NULL DEFAULT 0,
      request_pending INTEGER NOT NULL DEFAULT 0,
      post_prompt_state TEXT NOT NULL DEFAULT '',
      activity_json TEXT NOT NULL DEFAULT '[]'
    );
  `);

  function seedIfEmpty() {
    // Backward-compatible migration: ensure copyright column exists on older DBs.
    const songCols = db.prepare('PRAGMA table_info(songs)').all();
    if (!songCols.some((c) => c.name === 'copyright')) {
      db.exec("ALTER TABLE songs ADD COLUMN copyright TEXT NOT NULL DEFAULT ''");
    }

    const themeCount = db.prepare('SELECT COUNT(*) AS c FROM themes').get().c;
    if (themeCount < DEFAULT_THEMES.length) {
      const stmt = db.prepare('INSERT OR IGNORE INTO themes (id, name, data_json, updated_at) VALUES (?, ?, ?, ?)');
      const now = new Date().toISOString();
      for (const theme of DEFAULT_THEMES) {
        stmt.run(theme.id, theme.name, JSON.stringify(theme), now);
      }
    }

    const songCount = db.prepare('SELECT COUNT(*) AS c FROM songs').get().c;
    if (songCount === 0) {
      const stmt = db.prepare('INSERT INTO songs (id, title, author, lyrics, updated_at) VALUES (?, ?, ?, ?, ?)');
      const now = new Date().toISOString();
      for (const song of STARTER_SONGS) {
        stmt.run(song.id, song.title, song.author, song.lyrics, now);
      }
    }

    const presCount = db.prepare('SELECT COUNT(*) AS c FROM presentations').get().c;
    if (presCount === 0) {
      const stmt = db.prepare('INSERT INTO presentations (id, title, slides_json, updated_at) VALUES (?, ?, ?, ?)');
      const now = new Date().toISOString();
      for (const pres of STARTER_PRESENTATIONS) {
        stmt.run(pres.id, pres.title, JSON.stringify(pres.slides), now);
      }
    }

    const existingSettings = getSettingsRaw();
    const stmt = db.prepare('INSERT OR IGNORE INTO settings (key, value_json) VALUES (?, ?)');
    for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
      if (!(key in existingSettings)) {
        const finalVal =
          key === 'pairingCode'
            ? String(crypto.randomInt(100000, 1000000))
            : value;
        stmt.run(key, JSON.stringify(finalVal));
      }
    }
  }

  function getSettingsRaw() {
    const rows = db.prepare('SELECT key, value_json FROM settings').all();
    const out = {};
    for (const row of rows) {
      try {
        out[row.key] = JSON.parse(row.value_json);
      } catch {
        out[row.key] = null;
      }
    }
    return out;
  }

  seedIfEmpty();

  return {
    // Songs
    listSongs(query = '') {
      const q = String(query || '').trim().toLowerCase();
      if (!q) {
        return db
          .prepare('SELECT id, title, author, copyright, lyrics, updated_at AS updatedAt FROM songs ORDER BY LOWER(title) ASC')
          .all();
      }
      const like = `%${q}%`;
      return db
        .prepare(
          'SELECT id, title, author, copyright, lyrics, updated_at AS updatedAt FROM songs WHERE LOWER(title) LIKE ? OR LOWER(author) LIKE ? OR LOWER(copyright) LIKE ? OR LOWER(lyrics) LIKE ? ORDER BY LOWER(title) ASC'
        )
        .all(like, like, like, like);
    },
    getSong(id) {
      return db
        .prepare('SELECT id, title, author, copyright, lyrics, updated_at AS updatedAt FROM songs WHERE id = ?')
        .get(String(id || '')) || null;
    },
    saveSong(input) {
      const res = validateSong(input);
      if (!res.ok) throw new Error(res.error);
      const id = res.value.id || makeId('song');
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO songs (id, title, author, copyright, lyrics, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET title = excluded.title, author = excluded.author, copyright = excluded.copyright, lyrics = excluded.lyrics, updated_at = excluded.updated_at`
      ).run(id, res.value.title, res.value.author, res.value.copyright || '', res.value.lyrics, now);
      return this.getSong(id);
    },
    deleteSong(id) {
      db.prepare('DELETE FROM songs WHERE id = ?').run(String(id || ''));
      return { ok: true };
    },

    // Collections (user-defined song groups)
    listCollections() {
      return db
        .prepare('SELECT id, name, kind, song_ids_json AS songIdsJson, updated_at AS updatedAt FROM collections ORDER BY LOWER(name) ASC')
        .all()
        .map((r) => ({
          id: r.id,
          name: r.name,
          kind: r.kind,
          songIds: JSON.parse(r.songIdsJson || '[]'),
          updatedAt: r.updatedAt,
        }));
    },
    saveCollection(input) {
      const res = validateCollection(input);
      if (!res.ok) throw new Error(res.error);
      const id = res.value.id || makeId('col');
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO collections (id, name, kind, song_ids_json, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, kind = excluded.kind, song_ids_json = excluded.song_ids_json, updated_at = excluded.updated_at`
      ).run(id, res.value.name, res.value.kind, JSON.stringify(res.value.songIds), now);
      return { id, name: res.value.name, kind: res.value.kind, songIds: res.value.songIds, updatedAt: now };
    },
    deleteCollection(id) {
      db.prepare('DELETE FROM collections WHERE id = ?').run(String(id || ''));
      return { ok: true };
    },

    // Themes
    listThemes() {
      return db
        .prepare('SELECT data_json FROM themes ORDER BY LOWER(name) ASC')
        .all()
        .map((r) => JSON.parse(r.data_json));
    },
    saveTheme(input, options = {}) {
      const res = validateTheme(input, options);
      if (!res.ok) throw new Error(res.error);
      const id = res.value.id || makeId('theme');
      const theme = { ...res.value, id };
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO themes (id, name, data_json, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, data_json = excluded.data_json, updated_at = excluded.updated_at`
      ).run(id, theme.name, JSON.stringify(theme), now);
      return theme;
    },
    deleteTheme(id) {
      const rows = this.listThemes();
      if (rows.length <= 1) throw new Error('Cannot delete the last remaining theme.');
      db.prepare('DELETE FROM themes WHERE id = ?').run(String(id || ''));
      return { ok: true };
    },

    // Media
    listMedia() {
      return db
        .prepare('SELECT id, name, file_path AS filePath, media_type AS mediaType, added_at AS addedAt FROM media ORDER BY added_at DESC')
        .all();
    },
    addMedia({ name, filePath, mediaType }) {
      const id = makeId('media');
      const now = new Date().toISOString();
      const type = mediaType === 'video' ? 'video' : mediaType === 'audio' ? 'audio' : 'image';
      db.prepare(
        'INSERT INTO media (id, name, file_path, media_type, added_at) VALUES (?, ?, ?, ?, ?)'
      ).run(id, String(name || path.basename(filePath)).slice(0, 200), String(filePath), type, now);
      return { id, name: String(name || path.basename(filePath)), filePath: String(filePath), mediaType: type, addedAt: now };
    },
    deleteMedia(id) {
      const row = db.prepare('SELECT file_path AS filePath FROM media WHERE id = ?').get(String(id || ''));
      db.prepare('DELETE FROM media WHERE id = ?').run(String(id || ''));
      return { ok: true, filePath: row ? row.filePath : '' };
    },

    // Video marks & loop settings (per video, keyed by path+size+mtime with fallback path)
    getVideoMarks(videoKey, fallbackPath = '') {
      const key = String(videoKey || '').trim();
      const fb = String(fallbackPath || '').trim().replace(/\\/g, '/');
      let row = key
        ? db.prepare('SELECT video_key AS videoKey, file_path AS filePath, duration, data_json AS dataJson, updated_at AS updatedAt FROM video_marks WHERE video_key = ?').get(key)
        : null;
      if (!row && fb) {
        row = db
          .prepare('SELECT video_key AS videoKey, file_path AS filePath, duration, data_json AS dataJson, updated_at AS updatedAt FROM video_marks WHERE file_path = ? ORDER BY updated_at DESC LIMIT 1')
          .get(fb);
      }
      if (!row) {
        return {
          videoKey: key || fb,
          filePath: fb,
          duration: 0,
          ...emptyMarkData(),
        };
      }
      let parsed = {};
      try { parsed = JSON.parse(row.dataJson || '{}'); } catch { parsed = {}; }
      return {
        videoKey: row.videoKey,
        filePath: row.filePath,
        duration: Number(row.duration) || 0,
        updatedAt: row.updatedAt,
        ...normalizeMarkData(parsed, Number(row.duration) || 0),
      };
    },
    saveVideoMarks(videoKey, input = {}) {
      const key = String(videoKey || '').trim();
      if (!key) throw new Error('videoKey is required.');
      const filePath = String(input.filePath || '').trim().replace(/\\/g, '/');
      const duration = Number.isFinite(Number(input.duration)) && Number(input.duration) >= 0
        ? Number(input.duration)
        : 0;
      const data = normalizeMarkData(input, duration);
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO video_marks (video_key, file_path, duration, data_json, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(video_key) DO UPDATE SET
           file_path = excluded.file_path,
           duration = excluded.duration,
           data_json = excluded.data_json,
           updated_at = excluded.updated_at`
      ).run(key, filePath, duration, JSON.stringify(data), now);
      return {
        videoKey: key,
        filePath,
        duration,
        updatedAt: now,
        ...data,
      };
    },
    listAllVideoMarks() {
      const rows = db
        .prepare('SELECT video_key AS videoKey, file_path AS filePath, duration, data_json AS dataJson, updated_at AS updatedAt FROM video_marks ORDER BY updated_at DESC')
        .all();
      return rows.map((row) => {
        let parsed = {};
        try { parsed = JSON.parse(row.dataJson || '{}'); } catch { parsed = {}; }
        return {
          videoKey: row.videoKey,
          filePath: row.filePath,
          duration: Number(row.duration) || 0,
          updatedAt: row.updatedAt,
          ...normalizeMarkData(parsed, Number(row.duration) || 0),
        };
      });
    },

    // Presentations
    listPresentations() {
      return db
        .prepare('SELECT id, title, slides_json AS slidesJson, updated_at AS updatedAt FROM presentations ORDER BY LOWER(title) ASC')
        .all()
        .map((r) => ({ id: r.id, title: r.title, slides: JSON.parse(r.slidesJson), updatedAt: r.updatedAt }));
    },
    savePresentation(input) {
      const res = validatePresentation(input);
      if (!res.ok) throw new Error(res.error);
      const id = res.value.id || makeId('pres');
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO presentations (id, title, slides_json, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET title = excluded.title, slides_json = excluded.slides_json, updated_at = excluded.updated_at`
      ).run(id, res.value.title, JSON.stringify(res.value.slides), now);
      return { id, title: res.value.title, slides: res.value.slides, updatedAt: now };
    },
    deletePresentation(id) {
      db.prepare('DELETE FROM presentations WHERE id = ?').run(String(id || ''));
      return { ok: true };
    },

    // Settings (dark-only UI: always migrate saved "light" to "dark")
    getSettings() {
      return migrateDarkOnlySettings({ ...DEFAULT_SETTINGS, ...getSettingsRaw() });
    },
    updateSettings(patch) {
      if (!patch || typeof patch !== 'object') return this.getSettings();
      const stmt = db.prepare(
        `INSERT INTO settings (key, value_json) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json`
      );
      for (const [key, value] of Object.entries(patch)) {
        if (key in DEFAULT_SETTINGS) {
          const finalVal = key === 'themeMode' ? 'dark' : value;
          stmt.run(key, JSON.stringify(finalVal));
        }
      }
      return this.getSettings();
    },

    // API tokens (SHA-256 hashed at rest; raw token returned ONCE on creation)
    createToken(input) {
      const res = validateTokenInput(input);
      if (!res.ok) throw new Error(res.error);
      const id = makeId('tok');
      const rawToken = `jlyw_${crypto.randomBytes(24).toString('hex')}`;
      const tokenHash = hashToken(rawToken);
      const now = new Date().toISOString();
      db.prepare(
        'INSERT INTO api_tokens (id, name, token_hash, scope, created_at) VALUES (?, ?, ?, ?, ?)'
      ).run(id, res.value.name, tokenHash, res.value.scope, now);
      return {
        id,
        name: res.value.name,
        scope: res.value.scope,
        createdAt: now,
        token: rawToken,
      };
    },
    listTokens() {
      return db
        .prepare(
          'SELECT id, name, scope, created_at AS createdAt, revoked_at AS revokedAt, last_used_at AS lastUsedAt FROM api_tokens ORDER BY created_at DESC'
        )
        .all();
    },
    revokeToken(id) {
      const now = new Date().toISOString();
      db.prepare('UPDATE api_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').run(now, String(id || ''));
      return { ok: true };
    },
    verifyToken(rawToken) {
      if (typeof rawToken !== 'string' || !rawToken.trim()) return null;
      const candidateHash = hashToken(rawToken.trim());
      const rows = db
        .prepare('SELECT id, name, token_hash AS tokenHash, scope FROM api_tokens WHERE revoked_at IS NULL')
        .all();
      let matched = null;
      for (const row of rows) {
        if (safeEqualHex(row.tokenHash, candidateHash)) {
          matched = { id: row.id, name: row.name, scope: row.scope };
        }
      }
      if (matched) {
        db.prepare('UPDATE api_tokens SET last_used_at = ? WHERE id = ?').run(new Date().toISOString(), matched.id);
      }
      return matched;
    },

    // Audit log (write/mutation API calls), retained up to MAX_AUDIT_ROWS.
    logAudit({ tokenId = '', tokenName = '', scope = '', method = '', path: reqPath = '', status = 0, summary = '' }) {
      const now = new Date().toISOString();
      db.prepare(
        'INSERT INTO audit_log (ts, token_id, token_name, scope, method, path, status, summary) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(now, String(tokenId), String(tokenName), String(scope), String(method), String(reqPath), Number(status) || 0, String(summary).slice(0, 300));
      db.prepare(
        'DELETE FROM audit_log WHERE id <= (SELECT id FROM audit_log ORDER BY id DESC LIMIT 1 OFFSET ?)'
      ).run(MAX_AUDIT_ROWS);
    },
    listAuditLog(limit = 50) {
      const safeLimit = Math.max(1, Math.min(500, Number(limit) || 50));
      return db
        .prepare(
          'SELECT id, ts, token_id AS tokenId, token_name AS tokenName, scope, method, path, status, summary FROM audit_log ORDER BY id DESC LIMIT ?'
        )
        .all(safeLimit);
    },

    // Presenter share links (SHA-256 hashed tokens only; raw token returned ONCE on create)
    createPresenterShare(input = {}, { nowMs = Date.now(), ttlMs = HARD_EXPIRY_MS } = {}) {
      const scope = normalizeScope(input.scope || {
        collectionIds: input.collectionIds,
        itemIds: input.itemIds,
      });
      if (isScopeEmpty(scope)) {
        throw new Error('Select at least one collection or schedule item to share.');
      }
      const label = sanitizeLabel(input.label);
      const id = makeId('share');
      const rawToken = generatePresenterToken();
      const tokenHash = hashPresenterToken(rawToken);
      const createdAtMs = Number(nowMs);
      const clampedTtl = Math.max(60_000, Math.min(HARD_EXPIRY_MS, Number(ttlMs) || HARD_EXPIRY_MS));
      const createdAt = new Date(createdAtMs).toISOString();
      const expiresAt = new Date(createdAtMs + clampedTtl).toISOString();
      const requireRequest = input.requireRequest ? 1 : 0;

      db.prepare(
        `INSERT INTO presenter_shares
          (id, label, token_hash, scope_json, created_at, expires_at, revoked_at, last_seen_at, extended_count, handover_active, require_request, request_pending, post_prompt_state, activity_json)
         VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, 0, 0, ?, 0, '', '[]')`
      ).run(id, label, tokenHash, JSON.stringify(scope), createdAt, expiresAt, requireRequest);

      return {
        share: this.getPresenterShareById(id),
        token: rawToken,
      };
    },
    listPresenterShares() {
      return db
        .prepare('SELECT * FROM presenter_shares ORDER BY created_at DESC')
        .all()
        .map((row) => ({
          id: row.id,
          label: row.label,
          tokenHash: row.token_hash,
          scope: JSON.parse(row.scope_json || '{"collectionIds":[],"itemIds":[]}'),
          createdAt: row.created_at,
          expiresAt: row.expires_at,
          revokedAt: row.revoked_at || null,
          lastSeenAt: row.last_seen_at || null,
          extendedCount: Number(row.extended_count) || 0,
          handoverActive: Boolean(row.handover_active),
          requireRequest: Boolean(row.require_request),
          requestPending: Boolean(row.request_pending),
          postPromptState: row.post_prompt_state || '',
          activity: JSON.parse(row.activity_json || '[]'),
        }));
    },
    getPresenterShareById(id) {
      const row = db
        .prepare('SELECT * FROM presenter_shares WHERE id = ?')
        .get(String(id || ''));
      if (!row) return null;
      return {
        id: row.id,
        label: row.label,
        tokenHash: row.token_hash,
        scope: JSON.parse(row.scope_json || '{"collectionIds":[],"itemIds":[]}'),
        createdAt: row.created_at,
        expiresAt: row.expires_at,
        revokedAt: row.revoked_at || null,
        lastSeenAt: row.last_seen_at || null,
        extendedCount: Number(row.extended_count) || 0,
        handoverActive: Boolean(row.handover_active),
        requireRequest: Boolean(row.require_request),
        requestPending: Boolean(row.request_pending),
        postPromptState: row.post_prompt_state || '',
        activity: JSON.parse(row.activity_json || '[]'),
      };
    },
    findPresenterShareByToken(rawToken) {
      if (typeof rawToken !== 'string' || !rawToken || rawToken.length > 128) return null;
      if (!/^[A-Za-z0-9_-]+$/.test(rawToken)) return null;
      const rows = db.prepare('SELECT * FROM presenter_shares').all();
      let matched = null;
      for (const row of rows) {
        if (verifyPresenterToken(rawToken, row.token_hash)) {
          matched = row;
        }
      }
      if (!matched) return null;
      return {
        id: matched.id,
        label: matched.label,
        tokenHash: matched.token_hash,
        scope: JSON.parse(matched.scope_json || '{"collectionIds":[],"itemIds":[]}'),
        createdAt: matched.created_at,
        expiresAt: matched.expires_at,
        revokedAt: matched.revoked_at || null,
        lastSeenAt: matched.last_seen_at || null,
        extendedCount: Number(matched.extended_count) || 0,
        handoverActive: Boolean(matched.handover_active),
        requireRequest: Boolean(matched.require_request),
        requestPending: Boolean(matched.request_pending),
        postPromptState: matched.post_prompt_state || '',
        activity: JSON.parse(matched.activity_json || '[]'),
      };
    },
    updatePresenterShare(id, patch = {}, { nowMs = Date.now() } = {}) {
      const current = this.getPresenterShareById(id);
      if (!current) return null;
      const next = {
        handoverActive: patch.handoverActive !== undefined ? Boolean(patch.handoverActive) : current.handoverActive,
        requireRequest: patch.requireRequest !== undefined ? Boolean(patch.requireRequest) : current.requireRequest,
        requestPending: patch.requestPending !== undefined ? Boolean(patch.requestPending) : current.requestPending,
        postPromptState: patch.postPromptState !== undefined ? String(patch.postPromptState || '') : current.postPromptState,
        lastSeenAt: patch.lastSeenAt !== undefined ? patch.lastSeenAt : current.lastSeenAt,
        expiresAt: patch.expiresAt !== undefined ? patch.expiresAt : current.expiresAt,
        extendedCount: patch.extendedCount !== undefined ? Number(patch.extendedCount) : current.extendedCount,
        revokedAt: patch.revokedAt !== undefined ? patch.revokedAt : current.revokedAt,
        activity: patch.activityEntry
          ? appendActivity(current.activity, patch.activityEntry, nowMs)
          : current.activity,
      };
      db.prepare(
        `UPDATE presenter_shares
         SET handover_active = ?, require_request = ?, request_pending = ?, post_prompt_state = ?,
             last_seen_at = ?, expires_at = ?, extended_count = ?, revoked_at = ?, activity_json = ?
         WHERE id = ?`
      ).run(
        next.handoverActive ? 1 : 0,
        next.requireRequest ? 1 : 0,
        next.requestPending ? 1 : 0,
        next.postPromptState,
        next.lastSeenAt,
        next.expiresAt,
        next.extendedCount,
        next.revokedAt,
        JSON.stringify(next.activity),
        current.id
      );
      return this.getPresenterShareById(current.id);
    },
    revokePresenterShare(id, { nowMs = Date.now(), reason = 'revoked' } = {}) {
      const current = this.getPresenterShareById(id);
      if (!current) return null;
      const ts = new Date(nowMs).toISOString();
      return this.updatePresenterShare(id, {
        revokedAt: current.revokedAt || ts,
        handoverActive: false,
        requestPending: false,
        activityEntry: { who: 'operator', what: reason === 'expired' ? 'expired link' : 'revoked link' },
      }, { nowMs });
    },
    extendPresenterShare(id, { nowMs = Date.now(), extendByMs = 24 * 60 * 60 * 1000 } = {}) {
      const current = this.getPresenterShareById(id);
      if (!current) return { ok: false, error: 'Share not found.' };
      const res = computeExtendExpiry(current, nowMs, extendByMs);
      if (!res.ok) return res;
      const updated = this.updatePresenterShare(id, {
        expiresAt: res.expiresAt,
        extendedCount: res.extendedCount,
        activityEntry: { who: 'operator', what: 'extended link (max once)' },
      }, { nowMs });
      return { ok: true, share: updated };
    },
    expireStalePresenterShares(nowMs = Date.now()) {
      const rows = this.listPresenterShares();
      const expired = [];
      for (const s of rows) {
        if (s.revokedAt) continue;
        const expMs = Date.parse(s.expiresAt);
        if (Number.isFinite(expMs) && Number(nowMs) >= expMs) {
          const updated = this.revokePresenterShare(s.id, { nowMs, reason: 'expired' });
          if (updated) expired.push(updated);
        }
      }
      return expired;
    },

    close() {
      db.close();
    },
  };
}

module.exports = { createStore };
