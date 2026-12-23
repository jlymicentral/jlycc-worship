'use strict';

function buildPrompt(input) {
  const text = typeof input === 'string' ? input : (input && input.text) || '';
  const title = input && typeof input === 'object' ? String(input.title || '').trim() : '';
  if (!text.trim()) return '';
  return `${title ? `Title hint: ${title}\n` : ''}Reformat ONLY these pasted lyrics into slides (max 4 lines per slide):\n\n${text.trim()}`;
}

function validate(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, error: 'song-slides output must be an object.' };
  }
  const title = typeof data.title === 'string' ? data.title.trim().slice(0, 200) : '';
  const author = typeof data.author === 'string' ? data.author.trim().slice(0, 200) : '';
  if (!title) return { ok: false, error: 'song-slides output missing title.' };
  if (!Array.isArray(data.sections) || data.sections.length === 0) {
    return { ok: false, error: 'song-slides output requires a non-empty sections array.' };
  }

  const sections = [];
  for (const sec of data.sections) {
    if (!sec || typeof sec !== 'object') {
      return { ok: false, error: 'Each section must be an object.' };
    }
    const label = typeof sec.label === 'string' && sec.label.trim() ? sec.label.trim().slice(0, 60) : 'Verse';
    if (!Array.isArray(sec.slides) || sec.slides.length === 0) {
      return { ok: false, error: `Section "${label}" has no slides.` };
    }
    const slides = [];
    for (const slideText of sec.slides) {
      if (typeof slideText !== 'string' || !slideText.trim()) continue;
      const lines = slideText
        .replace(/\r\n?/g, '\n')
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length === 0) continue;
      if (lines.length > 4) {
        return { ok: false, error: `Slide in "${label}" exceeds max 4 lines (${lines.length}).` };
      }
      slides.push(lines.join('\n'));
    }
    if (slides.length === 0) {
      return { ok: false, error: `Section "${label}" has no valid slide text.` };
    }
    sections.push({ label, slides });
  }

  if (sections.length === 0) {
    return { ok: false, error: 'No valid sections produced.' };
  }

  return { ok: true, preview: { title, author, sections } };
}

function apply(preview, commands) {
  const blocks = [];
  for (const sec of preview.sections) {
    for (let i = 0; i < sec.slides.length; i += 1) {
      const label = sec.slides.length > 1 ? `${sec.label}` : sec.label;
      blocks.push(`${label}\n${sec.slides[i]}`);
    }
  }
  const song = commands.saveSong({
    title: preview.title,
    author: preview.author || '',
    lyrics: blocks.join('\n\n'),
  });
  return { ok: true, applied: 'song', song };
}

module.exports = { buildPrompt, validate, apply };
