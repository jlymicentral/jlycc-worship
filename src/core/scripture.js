'use strict';

const { BOOKS, findBookIndex } = require('./books');

const REF_RE = /^([1-3]?\s*[A-Za-z][A-Za-z\s.\-]*?)\s+(\d+)(?:\s*:\s*(\d+)(?:\s*[-–—]\s*(\d+))?)?$/;

/**
 * Parse a scripture reference string (English or Tagalog book names).
 * Examples: "John 3:16", "Jn 3:16-18", "1 Cor 13:4-7", "Juan 3:16", "Awit 23".
 *
 * @param {string} input
 * @returns {{ ok: true, book: string, bookIndex: number, chapter: number, startVerse: number, endVerse: number|null } | { ok: false, error: string }}
 */
function parseReference(input) {
  if (typeof input !== 'string' || !input.trim()) {
    return { ok: false, error: 'Reference is required.' };
  }

  const trimmed = input.trim().replace(/\s+/g, ' ');
  const match = trimmed.match(REF_RE);
  if (!match) {
    return { ok: false, error: `Invalid reference format: "${trimmed}".` };
  }

  const [, rawBook, rawChapter, rawStart, rawEnd] = match;
  const bookIndex = findBookIndex(rawBook);
  if (bookIndex === -1) {
    return { ok: false, error: `Unknown book: "${rawBook.trim()}".` };
  }

  const chapter = Number.parseInt(rawChapter, 10);
  if (!Number.isInteger(chapter) || chapter <= 0) {
    return { ok: false, error: `Invalid chapter: ${rawChapter}.` };
  }

  if (rawStart === undefined) {
    return {
      ok: true,
      book: BOOKS[bookIndex].name,
      bookIndex,
      chapter,
      startVerse: 1,
      endVerse: null,
    };
  }

  const startVerse = Number.parseInt(rawStart, 10);
  const endVerse = rawEnd !== undefined ? Number.parseInt(rawEnd, 10) : startVerse;

  if (!Number.isInteger(startVerse) || startVerse <= 0) {
    return { ok: false, error: `Invalid verse: ${rawStart}.` };
  }
  if (!Number.isInteger(endVerse) || endVerse <= 0) {
    return { ok: false, error: `Invalid end verse: ${rawEnd}.` };
  }
  if (endVerse < startVerse) {
    return { ok: false, error: `Verse range is reversed: ${startVerse}-${endVerse}.` };
  }

  return {
    ok: true,
    book: BOOKS[bookIndex].name,
    bookIndex,
    chapter,
    startVerse,
    endVerse,
  };
}

function formatReference(ref) {
  if (!ref || !ref.book || !ref.chapter) return '';
  if (ref.endVerse === null) return `${ref.book} ${ref.chapter}`;
  if (ref.startVerse === ref.endVerse) return `${ref.book} ${ref.chapter}:${ref.startVerse}`;
  return `${ref.book} ${ref.chapter}:${ref.startVerse}-${ref.endVerse}`;
}

/**
 * Look up verses for a parsed reference inside a normalized Bible object.
 * Normalized shape: { id, name, shortName, language, books: [{ name, chapters: string[][] }] }
 */
function lookupVerses(bible, ref) {
  if (!bible || !Array.isArray(bible.books)) {
    return { ok: false, error: 'Bible data is not loaded.' };
  }
  const book = bible.books[ref.bookIndex];
  if (!book || !Array.isArray(book.chapters)) {
    return { ok: false, error: `Book not found in ${bible.shortName || bible.name}.` };
  }
  const chapterVerses = book.chapters[ref.chapter - 1];
  if (!Array.isArray(chapterVerses)) {
    return { ok: false, error: `${ref.book} chapter ${ref.chapter} not found.` };
  }

  const start = Math.max(1, ref.startVerse);
  const end = ref.endVerse === null ? chapterVerses.length : Math.min(ref.endVerse, chapterVerses.length);

  if (start > chapterVerses.length) {
    return { ok: false, error: `${ref.book} ${ref.chapter}:${start} not found.` };
  }

  const verses = [];
  for (let v = start; v <= end; v += 1) {
    verses.push({
      book: ref.book,
      chapter: ref.chapter,
      verse: v,
      text: String(chapterVerses[v - 1] || '').trim(),
      reference: `${ref.book} ${ref.chapter}:${v}`,
    });
  }

  return { ok: true, verses };
}

/**
 * Normalize user-supplied or bundled Bible JSON into the canonical format.
 * Supports:
 *  - canonical: { books: [{ name, chapters: string[][] }] }
 *  - thiagobodruk: [{ abbrev, name, chapters: string[][] }]
 *  - getbible v2: { books: [{ nr, name, chapters: [{ chapter, verses: [{ verse, text }] }] }] }
 */
function normalizeBibleJson(raw, meta = {}) {
  if (!raw) throw new Error('Bible JSON is empty.');

  let books = [];
  if (Array.isArray(raw)) {
    // thiagobodruk format: array of 66 books
    books = raw.map((b, idx) => ({
      name: BOOKS[idx] ? BOOKS[idx].name : String(b.name || b.abbrev || `Book ${idx + 1}`),
      chapters: (b.chapters || []).map((ch) => (ch || []).map((v) => String(v || '').trim())),
    }));
  } else if (Array.isArray(raw.books)) {
    books = raw.books.map((b, idx) => {
      const chapters = (b.chapters || []).map((ch) => {
        if (Array.isArray(ch)) return ch.map((v) => String(v || '').trim());
        if (ch && Array.isArray(ch.verses)) {
          return ch.verses.map((v) => String(v.text || '').trim());
        }
        return [];
      });
      return {
        name: BOOKS[idx] ? BOOKS[idx].name : String(b.name || `Book ${idx + 1}`),
        chapters,
      };
    });
  } else {
    throw new Error('Unsupported Bible JSON structure.');
  }

  if (books.length !== 66) {
    throw new Error(`Expected 66 books in Bible JSON, got ${books.length}.`);
  }

  return {
    id: String(meta.id || raw.id || 'custom').toLowerCase(),
    name: String(meta.name || raw.name || 'Custom Bible'),
    shortName: String(meta.shortName || raw.shortName || meta.id || 'CUSTOM').toUpperCase(),
    language: String(meta.language || raw.language || 'en'),
    license: String(meta.license || raw.license || 'User supplied'),
    source: String(meta.source || raw.source || 'User supplied file'),
    books,
  };
}

module.exports = { parseReference, formatReference, lookupVerses, normalizeBibleJson };
