'use strict';

function buildPrompt(input, commands) {
  const text = typeof input === 'string' ? input : (input && input.text) || '';
  if (!text.trim()) return '';
  const songs = commands && typeof commands.listSongs === 'function' ? commands.listSongs() : [];
  const titles = songs.slice(0, 80).map((s) => `- ${s.title}`).join('\n');
  return [
    `Plan a worship service schedule for:\n${text.trim()}`,
    titles ? `\nAvailable library songs (prefer exact titles):\n${titles}` : '',
  ].filter(Boolean).join('\n');
}

function matchSong(library, title) {
  const needle = String(title || '').trim().toLowerCase();
  if (!needle) return null;
  const exact = library.find((s) => s.title.trim().toLowerCase() === needle);
  if (exact) return exact;
  return library.find((s) => s.title.trim().toLowerCase().includes(needle) || needle.includes(s.title.trim().toLowerCase())) || null;
}

function validate(data, { input, commands } = {}) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, error: 'service-planner output must be an object.' };
  }
  const title = typeof data.title === 'string' && data.title.trim() ? data.title.trim().slice(0, 120) : 'Planned Service';
  if (!Array.isArray(data.items) || data.items.length === 0) {
    return { ok: false, error: 'service-planner output requires a non-empty items array.' };
  }

  const library = commands && typeof commands.listSongs === 'function' ? commands.listSongs() : [];
  const bibleId = (input && typeof input === 'object' && input.bibleId) || 'kjv';
  const items = [];
  const dropped = [];

  for (const raw of data.items.slice(0, 30)) {
    if (!raw || typeof raw !== 'object') continue;
    const type = String(raw.type || '').trim().toLowerCase();
    const notes = typeof raw.notes === 'string' ? raw.notes.trim().slice(0, 200) : '';

    if (type === 'song') {
      const songTitle = typeof raw.title === 'string' ? raw.title.trim() : '';
      if (!songTitle) continue;
      const found = matchSong(library, songTitle);
      items.push({
        type: 'song',
        title: found ? found.title : songTitle,
        refId: found ? found.id : '',
        matchedLibrary: Boolean(found),
        notes,
      });
    } else if (type === 'scripture') {
      const ref = typeof raw.reference === 'string' ? raw.reference.trim() : '';
      const entryBibleId = (typeof raw.bibleId === 'string' && raw.bibleId.trim()) || bibleId;
      if (!ref) continue;
      if (!(commands && typeof commands.lookupScripture === 'function')) {
        return { ok: false, error: 'Local Bible lookup is unavailable; cannot verify scripture references.' };
      }
      const check = commands.lookupScripture({ bibleId: entryBibleId, reference: ref });
      if (!check || !check.ok) {
        dropped.push(ref);
        continue;
      }
      items.push({
        type: 'scripture',
        reference: check.reference || ref,
        bibleId: check.bible ? check.bible.id : entryBibleId,
        notes,
      });
    } else if (type === 'announcement') {
      const annTitle = typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim().slice(0, 120) : 'Announcement';
      const annText = typeof raw.text === 'string' ? raw.text.trim().slice(0, 500) : '';
      items.push({ type: 'announcement', title: annTitle, text: annText, notes });
    }
  }

  if (items.length === 0) {
    return { ok: false, error: 'No valid schedule items produced.' };
  }

  return { ok: true, preview: { title, items, droppedCount: dropped.length } };
}

function apply(preview, commands) {
  const added = [];
  for (const it of preview.items || []) {
    if (it.type === 'song') {
      const res = commands.addScheduleItem({
        type: 'song',
        refId: it.refId || '',
        title: it.title,
      });
      if (res && res.ok) added.push(it.title);
    } else if (it.type === 'scripture') {
      const res = commands.addScheduleItem({
        type: 'scripture',
        bibleId: it.bibleId || 'kjv',
        reference: it.reference,
      });
      if (res && res.ok) added.push(it.reference);
    } else if (it.type === 'announcement') {
      const res = commands.addScheduleItem({
        type: 'presentation',
        title: it.title,
        slides: [{ label: 'ANNOUNCEMENT', text: it.text || it.title }],
      });
      if (res && res.ok) added.push(it.title);
    }
  }
  return { ok: true, applied: 'schedule', added };
}

module.exports = { buildPrompt, validate, apply };
