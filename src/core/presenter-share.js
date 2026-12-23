'use strict';

const crypto = require('node:crypto');

const HARD_EXPIRY_MS = 96 * 60 * 60 * 1000; // 4 days (96 hours)
const HOURLY_CHECK_MS = 60 * 60 * 1000; // 1 hour
const MAX_EXTEND_COUNT = 1;
const MAX_LABEL_LEN = 120;
const MAX_SCOPE_IDS = 100;
const MAX_ACTIVITY_ENTRIES = 20;

const PRESENTER_ALLOWED_ACTIONS = new Set(['next', 'prev', 'jump']);

const DEFAULT_RATE_WINDOW_MS = 60_000;
const DEFAULT_BAD_TOKEN_MAX = 10;
const DEFAULT_LOCKOUT_MS = 5 * 60_000;
const DEFAULT_ACTION_MAX_PER_MIN = 60;

/**
 * Generates a 128-bit URL-safe random presenter token.
 * Raw token must NEVER be logged or persisted; only its SHA-256 hash is stored.
 */
function generatePresenterToken() {
  return crypto.randomBytes(16).toString('base64url');
}

function hashPresenterToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken || '')).digest('hex');
}

function safeEqualHex(hexA, hexB) {
  if (typeof hexA !== 'string' || typeof hexB !== 'string') return false;
  if (hexA.length === 0 || hexA.length !== hexB.length) return false;
  if (!/^[0-9a-f]+$/i.test(hexA) || !/^[0-9a-f]+$/i.test(hexB)) return false;
  const a = Buffer.from(hexA, 'hex');
  const b = Buffer.from(hexB, 'hex');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function verifyPresenterToken(rawToken, storedHash) {
  if (typeof rawToken !== 'string' || !rawToken || rawToken.length > 128) return false;
  if (!/^[A-Za-z0-9_-]+$/.test(rawToken)) return false;
  const candidateHash = hashPresenterToken(rawToken);
  return safeEqualHex(candidateHash, storedHash);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeLabel(label) {
  const s = String(label ?? '').replace(/[\r\n\t]+/g, ' ').trim();
  return s.slice(0, MAX_LABEL_LEN) || 'Shared slides';
}

function normalizeIdList(input) {
  if (!Array.isArray(input)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of input) {
    const id = String(raw ?? '').trim().slice(0, 128);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= MAX_SCOPE_IDS) break;
  }
  return out;
}

function normalizeScope(input = {}) {
  const src = input && typeof input === 'object' ? input : {};
  return {
    collectionIds: normalizeIdList(src.collectionIds),
    itemIds: normalizeIdList(src.itemIds),
  };
}

function isScopeEmpty(scope) {
  const s = normalizeScope(scope);
  return s.collectionIds.length === 0 && s.itemIds.length === 0;
}

/**
 * Computes hard expiry ceiling: always 96 hours after createdAtMs.
 */
function computeHardExpiryMs(createdAtMs) {
  return Number(createdAtMs) + HARD_EXPIRY_MS;
}

function computeRemainingMs(expiresAtMs, nowMs = Date.now()) {
  const rem = Number(expiresAtMs) - Number(nowMs);
  return rem > 0 ? rem : 0;
}

function formatRemaining(expiresAtMs, nowMs = Date.now()) {
  const rem = Number(expiresAtMs) - Number(nowMs);
  if (!Number.isFinite(rem) || rem <= 0) return 'expired';
  const totalMinutes = Math.floor(rem / 60_000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `expires in ${days}d ${hours}h`;
  if (hours > 0) return `expires in ${hours}h ${minutes}m`;
  if (minutes > 0) return `expires in ${minutes}m`;
  return 'expires in <1m';
}

function isShareExpired(share, nowMs = Date.now()) {
  if (!share) return true;
  if (share.revokedAt) return true;
  const expiresMs = typeof share.expiresAt === 'number'
    ? share.expiresAt
    : Date.parse(share.expiresAt);
  if (!Number.isFinite(expiresMs)) return true;
  return Number(nowMs) >= expiresMs;
}

/**
 * Computes a new expiry timestamp when the operator clicks "Extend".
 * Allowed at most once, and NEVER beyond createdAt + 96 hours.
 */
function computeExtendExpiry(share, nowMs = Date.now(), extendByMs = 24 * 60 * 60 * 1000) {
  if (!share) return { ok: false, error: 'Share not found.' };
  if (isShareExpired(share, nowMs)) return { ok: false, error: 'Link has expired or been revoked.' };
  const extendedCount = Number(share.extendedCount) || 0;
  if (extendedCount >= MAX_EXTEND_COUNT) {
    return { ok: false, error: 'Link can only be extended once.' };
  }
  const createdMs = typeof share.createdAt === 'number' ? share.createdAt : Date.parse(share.createdAt);
  const currentExpMs = typeof share.expiresAt === 'number' ? share.expiresAt : Date.parse(share.expiresAt);
  const hardCap = computeHardExpiryMs(createdMs);
  if (currentExpMs >= hardCap) {
    return { ok: false, error: 'Hard 96-hour (4-day) expiry cap reached. Create a new link instead.' };
  }
  const nextExpMs = Math.min(hardCap, currentExpMs + Math.max(0, Number(extendByMs) || 0));
  if (nextExpMs <= currentExpMs) {
    return { ok: false, error: 'Hard 96-hour (4-day) expiry cap reached. Create a new link instead.' };
  }
  return {
    ok: true,
    expiresAt: new Date(nextExpMs).toISOString(),
    extendedCount: extendedCount + 1,
  };
}

/**
 * Returns true if a schedule item is inside the given share scope.
 * Matches explicit schedule item IDs, song refId in a shared collection,
 * or explicit collectionId attached to the item.
 */
function isItemInScope(item, scope, collectionsById = new Map()) {
  if (!item || typeof item !== 'object') return false;
  const s = normalizeScope(scope);
  if (item.id && s.itemIds.includes(String(item.id))) return true;
  if (item.collectionId && s.collectionIds.includes(String(item.collectionId))) return true;
  if (item.refId && s.collectionIds.length > 0) {
    for (const colId of s.collectionIds) {
      const col = collectionsById instanceof Map
        ? collectionsById.get(colId)
        : (collectionsById && collectionsById[colId]);
      if (col && Array.isArray(col.songIds) && col.songIds.includes(String(item.refId))) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Derives the presenter control state for a share link.
 * States: 'expired' | 'preview' | 'unlocked' | 'locked'
 *
 * Rules:
 * - Expired/revoked -> 'expired'
 * - Handover explicitly active -> 'unlocked' (unless requireRequest is ON and not approved)
 * - Live item is inside scope -> 'unlocked' (unless requireRequest is ON and not approved)
 * - Otherwise if previously unlocked/handed-over -> 'locked'
 * - Default -> 'preview'
 */
function derivePresenterState(share, {
  liveItem = null,
  collectionsById = new Map(),
  nowMs = Date.now(),
  wasUnlocked = false,
} = {}) {
  if (isShareExpired(share, nowMs)) return 'expired';
  const inScope = liveItem ? isItemInScope(liveItem, share.scope, collectionsById) : false;
  const handover = Boolean(share.handoverActive);
  if (share.requireRequest) {
    // When "Presenter must request" is enabled, operator must explicitly approve (sets handoverActive = true).
    if (handover) return 'unlocked';
    return wasUnlocked ? 'locked' : 'preview';
  }
  if (handover || inScope) return 'unlocked';
  return wasUnlocked ? 'locked' : 'preview';
}

/**
 * Evaluates a presenter-initiated action strictly against scope and state.
 * Never trusts client-supplied item IDs; checks the server's current live item and share scope.
 */
function validatePresenterAction(msg, {
  share,
  presenterState,
  liveItem,
  collectionsById = new Map(),
  nowMs = Date.now(),
} = {}) {
  if (!share || isShareExpired(share, nowMs)) {
    return { ok: false, status: 410, error: 'This link has expired, ask the operator for a new one' };
  }
  if (!msg || typeof msg !== 'object') {
    return { ok: false, status: 400, error: 'Invalid action payload.' };
  }
  const action = String(msg.action || msg.cmd || '').trim();
  if (!PRESENTER_ALLOWED_ACTIONS.has(action)) {
    return { ok: false, status: 403, error: `Action not allowed for presenter: ${action || 'unknown'}` };
  }
  if (presenterState !== 'unlocked') {
    return { ok: false, status: 403, error: 'Presenter controls are currently locked.' };
  }
  if (!liveItem) {
    return { ok: false, status: 403, error: 'No active slide item in shared scope.' };
  }
  if (!isItemInScope(liveItem, share.scope, collectionsById)) {
    return { ok: false, status: 403, error: 'Active item is outside shared scope.' };
  }
  // If client sent an itemId, verify it matches the active scoped item (never trust arbitrary IDs).
  if (msg.itemId !== undefined && msg.itemId !== null && String(msg.itemId) !== String(liveItem.id)) {
    return { ok: false, status: 403, error: 'Target item is outside shared scope.' };
  }

  const slides = Array.isArray(liveItem.slides) ? liveItem.slides : [];
  if (action === 'jump') {
    const idx = Number(msg.slideIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx >= slides.length) {
      return { ok: false, status: 403, error: 'Slide index is outside shared scope.' };
    }
    return { ok: true, action: 'jump', slideIndex: idx };
  }
  return { ok: true, action };
}

/**
 * Strips all private/download fields from a slide for presenter preview/control.
 * Never exposes file paths, media URLs, or download links.
 */
function projectSlideForPresenter(slide, idx) {
  if (!slide || typeof slide !== 'object') return null;
  const hasBg = Boolean(slide.mediaPath || slide.bgColor || slide.bgImage);
  return {
    index: idx,
    label: String(slide.label || `Slide ${idx + 1}`),
    text: String(slide.text || ''),
    mediaType: slide.mediaType ? String(slide.mediaType) : '',
    hasBackground: hasBg,
  };
}

function projectItemForPresenter(item, liveItemId, liveSlideIndex) {
  if (!item || typeof item !== 'object') return null;
  const slides = Array.isArray(item.slides) ? item.slides : [];
  const isLive = Boolean(liveItemId && item.id === liveItemId);
  return {
    id: String(item.id || ''),
    type: String(item.type || 'song'),
    title: String(item.title || 'Untitled'),
    subtitle: String(item.subtitle || ''),
    isLive,
    liveSlideIndex: isLive ? liveSlideIndex : -1,
    slides: slides.map((s, i) => projectSlideForPresenter(s, i)).filter(Boolean),
  };
}

function appendActivity(existing, entry, nowMs = Date.now()) {
  const list = Array.isArray(existing) ? existing.slice() : [];
  const who = sanitizeLabel(entry && entry.who ? entry.who : 'presenter');
  const what = String(entry && entry.what ? entry.what : '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 120);
  if (!what) return list;
  list.unshift({ ts: new Date(nowMs).toISOString(), who, what });
  return list.slice(0, MAX_ACTIVITY_ENTRIES);
}

/**
 * Per-IP bad-token rate limiter with lockout.
 */
function createBadTokenLimiter({
  maxAttempts = DEFAULT_BAD_TOKEN_MAX,
  windowMs = DEFAULT_RATE_WINDOW_MS,
  lockoutMs = DEFAULT_LOCKOUT_MS,
  now = () => Date.now(),
} = {}) {
  const attempts = new Map();
  const lockedUntil = new Map();

  function isLocked(ip) {
    const key = String(ip || 'unknown');
    const until = lockedUntil.get(key) || 0;
    if (until > now()) {
      return { locked: true, retryAfterSec: Math.max(1, Math.ceil((until - now()) / 1000)) };
    }
    if (until > 0) lockedUntil.delete(key);
    return { locked: false, retryAfterSec: 0 };
  }

  function recordFailure(ip) {
    const key = String(ip || 'unknown');
    const t = now();
    const cutoff = t - windowMs;
    const list = (attempts.get(key) || []).filter((ts) => ts > cutoff);
    list.push(t);
    attempts.set(key, list);
    if (list.length >= maxAttempts) {
      lockedUntil.set(key, t + lockoutMs);
      attempts.delete(key);
      return { locked: true, retryAfterSec: Math.max(1, Math.ceil(lockoutMs / 1000)) };
    }
    return { locked: false, count: list.length };
  }

  function recordSuccess(ip) {
    const key = String(ip || 'unknown');
    attempts.delete(key);
  }

  return { isLocked, recordFailure, recordSuccess };
}

/**
 * Per-token presenter action rate limiter.
 */
function createActionLimiter({
  maxPerWindow = DEFAULT_ACTION_MAX_PER_MIN,
  windowMs = DEFAULT_RATE_WINDOW_MS,
  now = () => Date.now(),
} = {}) {
  const buckets = new Map();

  return function check(key) {
    const k = String(key || 'unknown');
    const t = now();
    const cutoff = t - windowMs;
    const list = (buckets.get(k) || []).filter((ts) => ts > cutoff);
    if (list.length >= maxPerWindow) {
      buckets.set(k, list);
      return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((list[0] + windowMs - t) / 1000)) };
    }
    list.push(t);
    buckets.set(k, list);
    return { allowed: true, retryAfterSec: 0 };
  };
}

/**
 * Builds the exact one-time Tailscale Funnel commands for the presenter port ONLY.
 * Never runs funnel automatically.
 */
function buildTailscaleFunnelInfo(presenterPort, { installed = false, activeUrl = '', rawStatus = '' } = {}) {
  const port = Number(presenterPort) || 8785;
  const enableCmd = `tailscale funnel --bg ${port}`;
  const disableCmd = 'tailscale funnel --bg off';
  const statusCmd = 'tailscale funnel status';
  const warning = activeUrl
    ? ''
    : 'Funnel is not active. LAN/hotspot link only — the presenter must be on the same network.';
  return {
    installed: Boolean(installed),
    port,
    active: Boolean(activeUrl),
    publicUrl: activeUrl || '',
    enableCmd,
    disableCmd,
    statusCmd,
    rawStatus: String(rawStatus || '').slice(0, 500),
    warning,
  };
}

/**
 * Extracts a public https://*.ts.net URL from `tailscale funnel status` output.
 */
function parseTailscaleFunnelUrl(statusOutput, presenterPort) {
  const text = String(statusOutput || '');
  if (!text) return '';
  const portStr = presenterPort ? String(presenterPort) : '';
  const urlMatch = text.match(/https:\/\/[a-z0-9.-]+\.ts\.net(?::\d+)?/i);
  if (!urlMatch) return '';
  if (portStr && !text.includes(portStr)) return '';
  return urlMatch[0].replace(/\/+$/, '');
}

module.exports = {
  HARD_EXPIRY_MS,
  HOURLY_CHECK_MS,
  MAX_EXTEND_COUNT,
  PRESENTER_ALLOWED_ACTIONS,
  generatePresenterToken,
  hashPresenterToken,
  safeEqualHex,
  verifyPresenterToken,
  escapeHtml,
  sanitizeLabel,
  normalizeScope,
  isScopeEmpty,
  computeHardExpiryMs,
  computeRemainingMs,
  formatRemaining,
  isShareExpired,
  computeExtendExpiry,
  isItemInScope,
  derivePresenterState,
  validatePresenterAction,
  projectSlideForPresenter,
  projectItemForPresenter,
  appendActivity,
  createBadTokenLimiter,
  createActionLimiter,
  buildTailscaleFunnelInfo,
  parseTailscaleFunnelUrl,
};
