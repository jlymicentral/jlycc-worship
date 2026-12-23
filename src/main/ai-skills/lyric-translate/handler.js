'use strict';

function buildPrompt(input) {
  const text = typeof input === 'string' ? input : (input && input.text) || '';
  const targetLang = (input && typeof input === 'object' && input.targetLang) || 'Tagalog';
  const title = (input && typeof input === 'object' && input.title) || '';
  if (!text.trim()) return '';
  return `Target language: ${targetLang}\n${title ? `Title: ${title}\n` : ''}Translate ONLY the following pasted lyrics, returning side-by-side pairs:\n\n${text.trim()}`;
}

function validate(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, error: 'lyric-translate output must be an object.' };
  }
  const title = typeof data.title === 'string' ? data.title.trim().slice(0, 200) : '';
  const sourceLang = typeof data.sourceLang === 'string' ? data.sourceLang.trim().slice(0, 40) : 'Original';
  const targetLang = typeof data.targetLang === 'string' ? data.targetLang.trim().slice(0, 40) : 'Translated';
  if (!title) return { ok: false, error: 'lyric-translate output missing title.' };
  if (!Array.isArray(data.pairs) || data.pairs.length === 0) {
    return { ok: false, error: 'lyric-translate output requires a non-empty pairs array.' };
  }

  const pairs = [];
  for (const p of data.pairs) {
    if (!p || typeof p !== 'object') continue;
    const label = typeof p.label === 'string' && p.label.trim() ? p.label.trim().slice(0, 60) : 'Verse';
    const source = typeof p.source === 'string' ? p.source.trim() : '';
    const translated = typeof p.translated === 'string' ? p.translated.trim() : '';
    if (!source || !translated) continue;
    pairs.push({ label, source, translated });
  }

  if (pairs.length === 0) {
    return { ok: false, error: 'No valid translation pairs produced.' };
  }

  return { ok: true, preview: { title, sourceLang, targetLang, pairs } };
}

function apply(preview, commands) {
  const blocks = preview.pairs.map((p) => {
    const srcLines = p.source.split('\n').map((l) => l.trim()).filter(Boolean);
    const trLines = p.translated.split('\n').map((l) => l.trim()).filter(Boolean);
    const count = Math.max(srcLines.length, trLines.length);
    const merged = [];
    for (let i = 0; i < count; i += 1) {
      if (srcLines[i] && trLines[i]) merged.push(`${srcLines[i]} | ${trLines[i]}`);
      else merged.push(srcLines[i] || trLines[i]);
    }
    return `${p.label}\n${merged.join('\n')}`;
  });
  const song = commands.saveSong({
    title: preview.title,
    author: `${preview.sourceLang} / ${preview.targetLang}`,
    lyrics: blocks.join('\n\n'),
  });
  return { ok: true, applied: 'song', song };
}

module.exports = { buildPrompt, validate, apply };
