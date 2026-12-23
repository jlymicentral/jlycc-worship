'use strict';

const crypto = require('node:crypto');

const MAX_MARKS = 200;
const MAX_MARK_NAME = 40;
const SEEK_LEAD_SEC = 0.08;
const MARK_EPSILON_SEC = 0.05;

function makeMarkId() {
  return `mk-${crypto.randomUUID().slice(0, 8)}`;
}

/**
 * Stable per-video persistence key from filePath + size + mtimeMs.
 * Falls back to filePath when stat metadata is unavailable.
 */
function computeVideoKey({ filePath = '', size = null, mtimeMs = null, fallbackId = '' } = {}) {
  const normPath = String(filePath || '').trim().replace(/\\/g, '/');
  if (!normPath) return String(fallbackId || '').trim();
  const hasSize = size !== null && size !== undefined && Number.isFinite(Number(size)) && Number(size) >= 0;
  const hasMtime = mtimeMs !== null && mtimeMs !== undefined && Number.isFinite(Number(mtimeMs)) && Number(mtimeMs) >= 0;
  if (hasSize && hasMtime) {
    return `${normPath}|${Math.floor(Number(size))}|${Math.floor(Number(mtimeMs))}`;
  }
  return normPath;
}

/**
 * Strip ASCII control characters, trim, and clamp name length to MAX_MARK_NAME.
 * HTML escaping is done at render time via escapeHtml/textContent.
 */
function sanitizeMarkName(rawName, fallback = 'Mark') {
  const cleaned = String(rawName === undefined || rawName === null ? '' : rawName)
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim();
  if (!cleaned) return String(fallback).slice(0, MAX_MARK_NAME);
  return cleaned.slice(0, MAX_MARK_NAME);
}

/**
 * Escape HTML special characters so mark names can never execute scripts (XSS).
 */
function escapeHtmlText(str) {
  return String(str === undefined || str === null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function clampTime(time, duration = 0) {
  const t = Number(time);
  if (!Number.isFinite(t)) return 0;
  const nonNeg = Math.max(0, t);
  const d = Number(duration);
  if (Number.isFinite(d) && d > 0) {
    return Math.min(d, nonNeg);
  }
  return nonNeg;
}

function roundTime(t) {
  return Math.round(Number(t) * 1000) / 1000;
}

function formatMarkTime(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

/**
 * Strict validation for API/MCP/IPC mark creation & updates.
 * Rejects NaN, non-finite, negative, > duration, and names longer than MAX_MARK_NAME.
 */
function validateMarkInput(input, duration = 0) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'Mark payload must be an object.' };
  }
  const time = Number(input.time);
  if (!Number.isFinite(time)) {
    return { ok: false, error: 'Mark time must be a finite number.' };
  }
  if (time < 0) {
    return { ok: false, error: 'Mark time must be >= 0.' };
  }
  const dur = Number(duration);
  if (Number.isFinite(dur) && dur > 0 && time > dur) {
    return { ok: false, error: `Mark time (${time}) exceeds video duration (${dur}).` };
  }
  if (input.name !== undefined && input.name !== null) {
    if (typeof input.name !== 'string') {
      return { ok: false, error: 'Mark name must be a string.' };
    }
    if (input.name.trim().length > MAX_MARK_NAME) {
      return { ok: false, error: `Mark name must be <= ${MAX_MARK_NAME} characters.` };
    }
  }
  return {
    ok: true,
    value: {
      time: roundTime(time),
      name: input.name !== undefined && input.name !== null ? sanitizeMarkName(input.name, '') : '',
    },
  };
}

function sortMarks(marks) {
  return [...marks].sort((a, b) => (a.time !== b.time ? a.time - b.time : String(a.id).localeCompare(String(b.id))));
}

function emptyMarkData() {
  return {
    marks: [],
    loopStart: null,
    loopEnd: null,
    loopOn: false,
    startOffset: null,
  };
}

function normalizeMarkData(raw, duration = 0) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const rawMarks = Array.isArray(src.marks) ? src.marks : [];
  const marks = [];
  const seenIds = new Set();

  for (let i = 0; i < rawMarks.length && marks.length < MAX_MARKS; i += 1) {
    const m = rawMarks[i];
    if (!m || typeof m !== 'object') continue;
    const t = Number(m.time);
    if (!Number.isFinite(t)) continue;
    let id = typeof m.id === 'string' && m.id.trim() ? m.id.trim().slice(0, 64) : makeMarkId();
    while (seenIds.has(id)) id = makeMarkId();
    seenIds.add(id);
    marks.push({
      id,
      time: roundTime(clampTime(t, duration)),
      name: sanitizeMarkName(m.name, `Mark ${marks.length + 1}`),
    });
  }

  const sorted = sortMarks(marks);
  let loopStart = src.loopStart !== null && src.loopStart !== undefined && Number.isFinite(Number(src.loopStart))
    ? roundTime(clampTime(src.loopStart, duration))
    : null;
  let loopEnd = src.loopEnd !== null && src.loopEnd !== undefined && Number.isFinite(Number(src.loopEnd))
    ? roundTime(clampTime(src.loopEnd, duration))
    : null;
  if (loopStart !== null && loopEnd !== null && loopEnd <= loopStart) {
    loopEnd = null;
  }
  const startOffset = src.startOffset !== null && src.startOffset !== undefined && Number.isFinite(Number(src.startOffset))
    ? roundTime(clampTime(src.startOffset, duration))
    : null;

  return {
    marks: sorted,
    loopStart,
    loopEnd,
    loopOn: Boolean(src.loopOn),
    startOffset,
  };
}

/**
 * Pure helper: add a mark, clamp time to 0..duration, enforce MAX_MARKS, keep sorted by time.
 */
function addMark(data, { time, name, id } = {}, duration = 0) {
  const base = normalizeMarkData(data, duration);
  if (base.marks.length >= MAX_MARKS) {
    return { ok: false, error: `Maximum of ${MAX_MARKS} marks reached.`, data: base };
  }
  const t = Number(time);
  if (!Number.isFinite(t)) {
    return { ok: false, error: 'Mark time must be a finite number.', data: base };
  }
  const clamped = roundTime(clampTime(t, duration));
  const mark = {
    id: typeof id === 'string' && id.trim() ? id.trim().slice(0, 64) : makeMarkId(),
    time: clamped,
    name: sanitizeMarkName(name, `Mark ${base.marks.length + 1}`),
  };
  const next = { ...base, marks: sortMarks([...base.marks, mark]) };
  return { ok: true, mark, data: next };
}

function updateMark(data, id, patch = {}, duration = 0) {
  const base = normalizeMarkData(data, duration);
  const idx = base.marks.findIndex((m) => m.id === id);
  if (idx === -1) return { ok: false, error: 'Mark not found.', data: base };
  const cur = base.marks[idx];
  const updated = {
    ...cur,
    time: patch.time !== undefined && Number.isFinite(Number(patch.time))
      ? roundTime(clampTime(patch.time, duration))
      : cur.time,
    name: patch.name !== undefined ? sanitizeMarkName(patch.name, cur.name) : cur.name,
  };
  const marks = [...base.marks];
  marks[idx] = updated;
  return { ok: true, mark: updated, data: { ...base, marks: sortMarks(marks) } };
}

function deleteMark(data, id) {
  const base = normalizeMarkData(data);
  const idx = base.marks.findIndex((m) => m.id === id);
  if (idx === -1) return { ok: false, error: 'Mark not found.', data: base };
  const marks = base.marks.filter((m) => m.id !== id);
  return { ok: true, data: { ...base, marks } };
}

function nextMark(marks, currentTime) {
  if (!Array.isArray(marks) || marks.length === 0) return null;
  const cur = Number.isFinite(Number(currentTime)) ? Number(currentTime) : 0;
  const sorted = sortMarks(marks);
  for (const m of sorted) {
    if (m.time > cur + MARK_EPSILON_SEC) return m;
  }
  return null;
}

function prevMark(marks, currentTime) {
  if (!Array.isArray(marks) || marks.length === 0) return null;
  const cur = Number.isFinite(Number(currentTime)) ? Number(currentTime) : 0;
  const sorted = sortMarks(marks);
  for (let i = sorted.length - 1; i >= 0; i -= 1) {
    if (sorted[i].time < cur - MARK_EPSILON_SEC) return sorted[i];
  }
  return null;
}

function resolveLoopPoint(marks, id, time, duration) {
  if (typeof id === 'string' && id.trim()) {
    const found = marks.find((m) => m.id === id.trim());
    if (!found) return { ok: false, error: `Mark not found: ${id}` };
    return { ok: true, value: found.time };
  }
  if (time === null) return { ok: true, value: null };
  if (time === undefined) return { ok: true, value: undefined };
  const num = Number(time);
  if (!Number.isFinite(num)) return { ok: false, error: 'Loop point must be a finite number.' };
  if (num < 0) return { ok: false, error: 'Loop point must be >= 0.' };
  const dur = Number(duration);
  if (Number.isFinite(dur) && dur > 0 && num > dur) {
    return { ok: false, error: `Loop point (${num}) exceeds video duration (${dur}).` };
  }
  return { ok: true, value: roundTime(clampTime(num, duration)) };
}

function setLoop(data, input = {}, duration = 0) {
  const base = normalizeMarkData(data, duration);
  const startRes = resolveLoopPoint(base.marks, input.startId, input.startTime, duration);
  if (!startRes.ok) return { ok: false, error: startRes.error, data: base };
  const endRes = resolveLoopPoint(base.marks, input.endId, input.endTime, duration);
  if (!endRes.ok) return { ok: false, error: endRes.error, data: base };

  const loopStart = startRes.value !== undefined ? startRes.value : base.loopStart;
  const loopEnd = endRes.value !== undefined ? endRes.value : base.loopEnd;

  if (loopStart !== null && loopEnd !== null && loopEnd <= loopStart) {
    return { ok: false, error: 'Loop end must be greater than loop start.', data: base };
  }

  let startOffset = base.startOffset;
  if (input.startOffset === null) {
    startOffset = null;
  } else if (input.startOffset !== undefined) {
    const off = Number(input.startOffset);
    if (!Number.isFinite(off) || off < 0) {
      return { ok: false, error: 'startOffset must be a non-negative finite number.', data: base };
    }
    const dur = Number(duration);
    if (Number.isFinite(dur) && dur > 0 && off > dur) {
      return { ok: false, error: `startOffset (${off}) exceeds video duration (${dur}).`, data: base };
    }
    startOffset = roundTime(clampTime(off, duration));
  }

  const loopOn = typeof input.loopOn === 'boolean' ? input.loopOn : base.loopOn;
  return {
    ok: true,
    data: {
      ...base,
      loopStart,
      loopEnd,
      loopOn,
      startOffset,
    },
  };
}

/**
 * Pure loop function (from parity3.md ADDENDUM 2).
 * Returns the next seek time when playback reaches the loop end (with slight lead to hide flash),
 * or null if no jump is needed.
 */
function nextTime(current, start, end, duration, loopOn, leadSec = SEEK_LEAD_SEC) {
  if (!loopOn) return null;
  const dur = Number(duration);
  const cur = Number(current);
  if (!Number.isFinite(cur) || !Number.isFinite(dur) || dur <= 0) return null;

  const loopStart = start !== null && start !== undefined && Number.isFinite(Number(start))
    ? Math.max(0, Math.min(dur, Number(start)))
    : 0;
  const loopEnd = end !== null && end !== undefined && Number.isFinite(Number(end))
    ? Math.max(0, Math.min(dur, Number(end)))
    : dur;

  if (loopEnd <= loopStart) return null;

  const lead = Number.isFinite(Number(leadSec)) && Number(leadSec) >= 0 ? Number(leadSec) : 0;
  const threshold = Math.max(loopStart, loopEnd - lead);

  if (cur >= threshold || cur >= dur - 0.001) {
    return loopStart;
  }
  return null;
}

/**
 * Creates a debounced seek dispatcher that ignores new seeks while one is pending.
 */
function createDebouncedSeeker(sendFn, { debounceMs = 150, timeoutMs = 1500, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  let timer = null;
  let pending = false;
  let safetyTimer = null;

  function markSettled() {
    pending = false;
    if (safetyTimer) {
      clearTimer(safetyTimer);
      safetyTimer = null;
    }
  }

  function requestSeek(payload) {
    if (pending) return false;
    if (timer) clearTimer(timer);
    timer = setTimer(() => {
      timer = null;
      if (pending) return;
      pending = true;
      safetyTimer = setTimer(() => {
        pending = false;
        safetyTimer = null;
      }, timeoutMs);
      sendFn(payload);
    }, debounceMs);
    return true;
  }

  function cancel() {
    if (timer) {
      clearTimer(timer);
      timer = null;
    }
    markSettled();
  }

  return {
    requestSeek,
    markSettled,
    cancel,
    isPending: () => pending,
  };
}

module.exports = {
  MAX_MARKS,
  MAX_MARK_NAME,
  SEEK_LEAD_SEC,
  computeVideoKey,
  sanitizeMarkName,
  escapeHtmlText,
  clampTime,
  roundTime,
  formatMarkTime,
  validateMarkInput,
  emptyMarkData,
  normalizeMarkData,
  addMark,
  updateMark,
  deleteMark,
  nextMark,
  prevMark,
  setLoop,
  nextTime,
  createDebouncedSeeker,
};
