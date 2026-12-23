'use strict';

function buildPrompt(input) {
  const text = typeof input === 'string' ? input : (input && input.text) || '';
  if (!text.trim()) return '';
  return `Suggest up to 6 relevant Bible references for this topic/question:\n\n${text.trim()}`;
}

function validate(data, { input, commands } = {}) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, error: 'scripture-finder output must be an object.' };
  }
  if (!Array.isArray(data.references)) {
    return { ok: false, error: 'scripture-finder output requires a references array.' };
  }

  const bibleId = (input && typeof input === 'object' && input.bibleId) || 'kjv';
  const verified = [];
  const dropped = [];

  for (const entry of data.references.slice(0, 12)) {
    if (!entry || typeof entry !== 'object') continue;
    const ref = typeof entry.reference === 'string' ? entry.reference.trim() : '';
    const reason = typeof entry.reason === 'string' ? entry.reason.trim().slice(0, 200) : '';
    if (!ref) continue;

    if (commands && typeof commands.lookupScripture === 'function') {
      const check = commands.lookupScripture({ bibleId, reference: ref });
      if (!check || !check.ok) {
        dropped.push(ref);
        continue;
      }
      verified.push({
        reference: check.reference || ref,
        reason,
        bibleId: check.bible ? check.bible.id : bibleId,
        text: (check.verses || []).map((v) => `${v.verse}. ${v.text}`).join(' '),
      });
    } else {
      verified.push({ reference: ref, reason, bibleId, text: '' });
    }
  }

  if (verified.length === 0 && data.references.length > 0 && dropped.length === 0) {
    return { ok: false, error: 'No valid references in model output.' };
  }

  return { ok: true, preview: { references: verified, dropped } };
}

function apply(preview, commands) {
  const added = [];
  for (const item of preview.references || []) {
    const res = commands.addScheduleItem({
      type: 'scripture',
      bibleId: item.bibleId || 'kjv',
      reference: item.reference,
    });
    if (res && res.ok) added.push(item.reference);
  }
  return { ok: true, applied: 'scriptures', added };
}

module.exports = { buildPrompt, validate, apply };
