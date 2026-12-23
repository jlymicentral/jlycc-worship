'use strict';

const { BOOKS } = require('./books');
const { formatReference, lookupVerses } = require('./scripture');
const { buildRefKey, DEFAULT_DEDUPE_WINDOW_MS } = require('./listen-detector');

const MAX_QUEUE = 3;
const DEFAULT_POPUP_TIMEOUT_SEC = 20;
const MAX_TRANSCRIPT_MEMORY = 20;

/**
 * Pure state machine for the Listen confirmation popup.
 * Guarantees: NOTHING reaches Preview or Live without an explicit operator action.
 */
function createListenPopupController({
  timeoutSec = DEFAULT_POPUP_TIMEOUT_SEC,
  dedupeWindowMs = DEFAULT_DEDUPE_WINDOW_MS,
  maxQueue = MAX_QUEUE,
  maxTranscripts = MAX_TRANSCRIPT_MEMORY,
  onPreview = null,
  onLive = null,
  onChange = null,
  now = () => Date.now(),
} = {}) {
  let queue = []; // newest first, length <= maxQueue
  let seq = 1;
  const dedupeMap = new Map(); // refKey -> lastShownMs
  let transcripts = []; // in-memory ring buffer, max 20
  let currentTimeoutSec = Math.max(5, Math.min(120, Number(timeoutSec) || DEFAULT_POPUP_TIMEOUT_SEC));
  let currentDedupeMs = Math.max(0, Number(dedupeWindowMs) || 0);

  function notify() {
    if (typeof onChange === 'function') onChange(getState());
  }

  function pruneExpired(nowMs = now()) {
    const before = queue.length;
    queue = queue.filter((item) => nowMs < item.expiresAtMs);
    if (queue.length !== before) notify();
    return before - queue.length;
  }

  function pruneDedupe(nowMs = now()) {
    for (const [k, ts] of dedupeMap.entries()) {
      if (nowMs - ts >= currentDedupeMs) dedupeMap.delete(k);
    }
  }

  function recordTranscript(text) {
    const clean = String(text || '').trim();
    if (!clean) return;
    transcripts.push({ text: clean, ts: now() });
    if (transcripts.length > maxTranscripts) {
      transcripts = transcripts.slice(transcripts.length - maxTranscripts);
    }
  }

  function isDuplicate(refKey, nowMs = now()) {
    if (!refKey || currentDedupeMs <= 0) return false;
    pruneDedupe(nowMs);
    const last = dedupeMap.get(refKey);
    return last !== undefined && nowMs - last < currentDedupeMs;
  }

  function enqueue(candidate, { bibleId = 'kjv', transcript = '' } = {}) {
    if (!candidate || !Number.isInteger(candidate.bookIndex)) {
      return { enqueued: false, reason: 'invalid' };
    }
    const nowMs = now();
    pruneExpired(nowMs);

    const refKey = candidate.key || buildRefKey(candidate);
    if (isDuplicate(refKey, nowMs)) {
      return { enqueued: false, reason: 'duplicate', refKey };
    }
    dedupeMap.set(refKey, nowMs);

    const item = {
      id: `lp-${seq++}`,
      heard: String(transcript || candidate.sourceText || '').trim(),
      createdAtMs: nowMs,
      expiresAtMs: nowMs + currentTimeoutSec * 1000,
      timeoutSec: currentTimeoutSec,
      confidence: candidate.confidence || 0,
      draft: {
        bookIndex: candidate.bookIndex,
        book: candidate.book || (BOOKS[candidate.bookIndex] ? BOOKS[candidate.bookIndex].name : ''),
        chapter: candidate.chapter,
        startVerse: candidate.startVerse,
        endVerse: candidate.endVerse,
        bibleId,
        reference: candidate.reference || formatReference(candidate),
        previewText: candidate.previewText || '',
      },
      alternatives: Array.isArray(candidate.alternatives) ? candidate.alternatives.slice(0, 3) : [],
    };

    // Newest first, cap at maxQueue (drops oldest)
    queue.unshift(item);
    if (queue.length > maxQueue) {
      queue = queue.slice(0, maxQueue);
    }

    notify();
    return { enqueued: true, item };
  }

  function getActive() {
    pruneExpired();
    return queue.length > 0 ? queue[0] : null;
  }

  function editDraft(id, patch = {}, bible = null) {
    const item = queue.find((x) => x.id === id) || queue[0];
    if (!item) return null;
    const d = item.draft;
    if (patch.bookIndex !== undefined && Number.isInteger(Number(patch.bookIndex))) {
      const idx = Number(patch.bookIndex);
      if (idx >= 0 && idx < BOOKS.length) {
        d.bookIndex = idx;
        d.book = BOOKS[idx].name;
      }
    }
    if (patch.chapter !== undefined) {
      const ch = Number.parseInt(patch.chapter, 10);
      if (Number.isInteger(ch) && ch >= 1) d.chapter = ch;
    }
    if (patch.startVerse !== undefined) {
      const sv = Number.parseInt(patch.startVerse, 10);
      if (Number.isInteger(sv) && sv >= 1) d.startVerse = sv;
    }
    if (patch.endVerse !== undefined) {
      if (patch.endVerse === null || patch.endVerse === '') {
        d.endVerse = null;
      } else {
        const ev = Number.parseInt(patch.endVerse, 10);
        if (Number.isInteger(ev) && ev >= d.startVerse) d.endVerse = ev;
      }
    }
    if (typeof patch.bibleId === 'string' && patch.bibleId.trim()) {
      d.bibleId = patch.bibleId.trim();
    }
    d.reference = formatReference(d);
    if (bible) {
      const res = lookupVerses(bible, d);
      d.previewText = res.ok
        ? res.verses.slice(0, 3).map((v) => `${v.verse} ${v.text}`).join(' ')
        : `(Not found: ${res.error})`;
    }
    notify();
    return item;
  }

  function selectAlternative(id, altIndex, bible = null) {
    const item = queue.find((x) => x.id === id) || queue[0];
    if (!item) return null;
    const alt = item.alternatives[altIndex];
    if (!alt) return null;
    const prevDraft = { ...item.draft };
    item.draft = {
      bookIndex: alt.bookIndex,
      book: alt.book || (BOOKS[alt.bookIndex] ? BOOKS[alt.bookIndex].name : ''),
      chapter: alt.chapter,
      startVerse: alt.startVerse,
      endVerse: alt.endVerse,
      bibleId: prevDraft.bibleId,
      reference: alt.reference || formatReference(alt),
      previewText: alt.previewText || '',
    };
    item.alternatives[altIndex] = {
      ...prevDraft,
      reference: prevDraft.reference || formatReference(prevDraft),
      confidence: item.confidence,
    };
    if (bible && !item.draft.previewText) {
      const res = lookupVerses(bible, item.draft);
      if (res.ok) {
        item.draft.previewText = res.verses.slice(0, 3).map((v) => `${v.verse} ${v.text}`).join(' ');
      }
    }
    notify();
    return item;
  }

  function removeItem(id) {
    const idx = id ? queue.findIndex((x) => x.id === id) : 0;
    if (idx === -1 || queue.length === 0) return null;
    const [removed] = queue.splice(idx, 1);
    notify();
    return removed;
  }

  function confirmPreview(id) {
    pruneExpired();
    const removed = removeItem(id);
    if (!removed) return { ok: false, reason: 'missing' };
    if (typeof onPreview === 'function') onPreview({ ...removed.draft });
    return { ok: true, action: 'preview', draft: { ...removed.draft } };
  }

  function confirmLive(id) {
    pruneExpired();
    const removed = removeItem(id);
    if (!removed) return { ok: false, reason: 'missing' };
    if (typeof onLive === 'function') onLive({ ...removed.draft });
    return { ok: true, action: 'live', draft: { ...removed.draft } };
  }

  function dismiss(id) {
    const removed = removeItem(id);
    if (!removed) return { ok: false, reason: 'missing' };
    return { ok: true, action: 'dismiss', id: removed.id };
  }

  function clear() {
    queue = [];
    notify();
  }

  function setConfig({ timeoutSec: t, dedupeWindowMs: d } = {}) {
    if (t !== undefined) currentTimeoutSec = Math.max(5, Math.min(120, Number(t) || DEFAULT_POPUP_TIMEOUT_SEC));
    if (d !== undefined) currentDedupeMs = Math.max(0, Number(d) || 0);
  }

  function getState() {
    pruneExpired();
    return {
      active: queue.length > 0 ? queue[0] : null,
      queue: queue.map((item) => ({
        ...item,
        draft: { ...item.draft },
        alternatives: item.alternatives.map((a) => ({ ...a })),
      })),
      pendingCount: queue.length,
      transcripts: transcripts.slice(),
      timeoutSec: currentTimeoutSec,
      alwaysAsk: true, // Fixed invariant: no auto mode
    };
  }

  return {
    enqueue,
    getActive,
    editDraft,
    selectAlternative,
    confirmPreview,
    confirmLive,
    dismiss,
    clear,
    pruneExpired,
    recordTranscript,
    setConfig,
    getState,
    isDuplicate,
  };
}

module.exports = {
  MAX_QUEUE,
  DEFAULT_POPUP_TIMEOUT_SEC,
  MAX_TRANSCRIPT_MEMORY,
  createListenPopupController,
};
