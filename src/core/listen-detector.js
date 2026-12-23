'use strict';

const { BOOKS, findBookIndex, normalizeBookKey } = require('./books');
const { formatReference, lookupVerses } = require('./scripture');

const DEFAULT_THRESHOLD = 0.65;
const DEFAULT_DEDUPE_WINDOW_MS = 60 * 1000;

const CUE_PATTERNS = [
  /\b(?:turn|open|go|flip|skip|head)\s+(?:your\s+bibles?\s+)?to\b/i,
  /\blet(?:'s| us)\s+(?:read|open|turn|look)\s+(?:from|to|at|in)?\b/i,
  /\bread(?:ing)?\s+from\b/i,
  /\blook\s+at\b/i,
  /\bbuksan\s+(?:po\s+)?natin(?:\s+(?:ang|sa))?\b/i,
  /\btayo\s+ay\s+pumunta\s+sa\b/i,
  /\bpumunta\s+(?:po\s+)?tayo\s+sa\b/i,
  /\bpumunta\s+sa\b/i,
  /\bbasahin\s+(?:po\s+)?natin(?:\s+(?:ang|sa))?\b/i,
  /\bt(?:i|in)gnan\s+(?:po\s+)?natin(?:\s+(?:ang|sa))?\b/i,
];

const ORDINAL_MAP = new Map([
  ['first', '1'], ['1st', '1'], ['una', '1'], ['unang', '1'],
  ['second', '2'], ['2nd', '2'], ['ikalawa', '2'], ['ikalawang', '2'], ['pangalawa', '2'], ['pangalawang', '2'],
  ['third', '3'], ['3rd', '3'], ['ikatlo', '3'], ['ikatlong', '3'], ['pangatlo', '3'], ['pangatlong', '3'],
]);

const EXTRA_BOOK_ALIASES = new Map([
  ['psalm', 18], ['psalms', 18], ['awit', 18], ['mga awit', 18],
  ['proverb', 19], ['proverbs', 19], ['kawikaan', 19], ['mga kawikaan', 19],
  ['corinthians', -1], // requires 1 or 2 prefix
  ['corinto', -1],
  ['genesis', 0], ['henes', 0],
  ['exodus', 1], ['exodo', 1],
  ['romans', 44], ['roman', 44], ['roma', 44], ['mga taga roma', 44],
  ['john', 42], ['juan', 42],
  ['matthew', 39], ['mateo', 39],
  ['mark', 40], ['marcos', 40],
  ['luke', 41], ['lucas', 41],
  ['acts', 43], ['gawa', 43], ['mga gawa', 43],
  ['revelation', 65], ['revelations', 65], ['pahayag', 65],
  ['1 corinthians', 45], ['1 cor', 45], ['1 corinto', 45], ['1 mga taga corinto', 45],
  ['2 corinthians', 46], ['2 cor', 46], ['2 corinto', 46], ['2 mga taga corinto', 46],
  ['1 john', 61], ['1 juan', 61],
  ['2 john', 62], ['2 juan', 62],
  ['3 john', 63], ['3 juan', 63],
  ['1 timothy', 53], ['1 timoteo', 53],
  ['2 timothy', 54], ['2 timoteo', 54],
  ['1 peter', 59], ['1 pedro', 59],
  ['2 peter', 60], ['2 pedro', 60],
  ['1 thessalonians', 51], ['1 tesalonica', 51],
  ['2 thessalonians', 52], ['2 tesalonica', 52],
  ['1 samuel', 8], ['2 samuel', 9],
  ['1 kings', 10], ['1 hari', 10], ['1 mga hari', 10],
  ['2 kings', 11], ['2 hari', 11], ['2 mga hari', 11],
  ['1 chronicles', 12], ['1 cronica', 12], ['1 mga cronica', 12],
  ['2 chronicles', 13], ['2 cronica', 13], ['2 mga cronica', 13],
]);

// Build sorted list of all recognizable book phrases (longest first).
const BOOK_PHRASES = (() => {
  const map = new Map();
  BOOKS.forEach((book, index) => {
    const all = [book.name, book.tl, ...book.aliases];
    for (const raw of all) {
      const k = normalizeBookKey(raw);
      if (k && k.length >= 3 && !map.has(k)) {
        map.set(k, index);
      }
    }
  });
  for (const [k, idx] of EXTRA_BOOK_ALIASES.entries()) {
    if (idx >= 0) map.set(normalizeBookKey(k), idx);
  }
  return Array.from(map.entries())
    .sort((a, b) => b[0].length - a[0].length)
    .map(([phrase, bookIndex]) => ({ phrase, bookIndex }));
})();

const EN_ONES = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5,
  six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};

const EN_TENS = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

const TL_UNITS = {
  isa: 1, isang: 1,
  dalawa: 2, dalawang: 2,
  tatlo: 3, tatlong: 3,
  apat: 4,
  lima: 5, limang: 5,
  anim: 6,
  pito: 7, pitong: 7,
  walo: 8, walong: 8,
  siyam: 9, siyamnapu: 90,
  sampu: 10, sampung: 10,
  labingisa: 11, labingdalawa: 12, labintatlo: 13, labingapat: 14,
  labinlima: 15, labinganim: 16, labinpito: 17, labingwalo: 18, labinsiyam: 19,
  dalawampu: 20, tatlumpu: 30, apatnapu: 40, limampu: 50,
  animnapu: 60, pitumpu: 70, walumpu: 80,
};

const CHAPTER_WORDS = new Set(['chapter', 'chap', 'ch', 'kabanata', 'kapitulo', 'tsapter']);
const VERSE_WORDS = new Set(['verse', 'verses', 'v', 'vv', 'vs', 'talata', 'bersikulo', 'berso']);
const RANGE_WORDS = new Set(['to', 'through', 'thru', 'hanggang', 'until']);

function hasCuePhrase(text) {
  return CUE_PATTERNS.some((re) => re.test(text));
}

function normalizeTranscript(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/[“”"'`.,!?();]+/g, ' ')
    .replace(/\b(\d+)\s*:\s*(\d+)\s*[-–—]\s*(\d+)\b/g, ' $1:$2-$3 ')
    .replace(/\b(\d+)\s*:\s*(\d+)(?!\s*[-–—\d])\b/g, ' $1:$2 ')
    .replace(/(?<!:\s*\d*)\b(\d+)\s*[-–—]\s*(\d+)\b/g, ' $1-$2 ')
    .replace(/(?<!\d)[-–—]|[-–—](?!\d)/g, ' ')
    .replace(/\b(labing|labin)\s+(isa|dalawa|tatlo|apat|lima|anim|pito|walo|siyam)\b/g, '$1$2')
    .replace(/\b(dalawampu|tatlumpu|apatnapu|limampu|animnapu|pitumpu|walumpu|siyamnapu)\s*(?:at|t)\s+/g, '$1 ')
    .replace(/\b(apat|anim|siyam)\s+na\b/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeOrdinals(tokens) {
  const out = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (ORDINAL_MAP.has(tok) && i + 1 < tokens.length) {
      out.push(ORDINAL_MAP.get(tok));
    } else {
      out.push(tok);
    }
  }
  return out;
}

/**
 * Try to parse a single spoken or numeric integer starting at tokens[idx].
 * Returns { value, length } or null.
 */
function parseNumberAt(tokens, idx, lang = 'both') {
  if (idx >= tokens.length) return null;
  const tok = tokens[idx];

  // Literal integer token
  if (/^\d{1,3}$/.test(tok)) {
    return { value: Number.parseInt(tok, 10), length: 1 };
  }

  const allowEn = lang === 'en' || lang === 'both';
  const allowTl = lang === 'tl' || lang === 'both';

  // English numbers: e.g. "one hundred nineteen", "twenty eight", "sixteen"
  if (allowEn) {
    if (tok === 'hundred') return { value: 100, length: 1 };
    if (tok in EN_ONES) {
      const base = EN_ONES[tok];
      if (base >= 1 && base <= 9 && tokens[idx + 1] === 'hundred') {
        let total = base * 100;
        let len = 2;
        if (tokens[idx + len] === 'and') len += 1;
        const tail = parseNumberAt(tokens, idx + len, 'en');
        if (tail && tail.value > 0 && tail.value < 100) {
          total += tail.value;
          len += tail.length;
        }
        return { value: total, length: len };
      }
      return { value: base, length: 1 };
    }
    if (tok in EN_TENS) {
      const tens = EN_TENS[tok];
      const next = tokens[idx + 1];
      if (next && next in EN_ONES && EN_ONES[next] >= 1 && EN_ONES[next] <= 9) {
        return { value: tens + EN_ONES[next], length: 2 };
      }
      return { value: tens, length: 1 };
    }
  }

  // Tagalog numbers: e.g. "tatlo", "dalawampu walo", "isang daan at labinsiyam"
  if (allowTl) {
    if (tok === 'daan' || tok === 'daang') {
      let total = 100;
      let len = 1;
      if (tokens[idx + len] === 'at') len += 1;
      const tail = parseNumberAt(tokens, idx + len, 'tl');
      if (tail && tail.value > 0 && tail.value < 100) {
        total += tail.value;
        len += tail.length;
      }
      return { value: total, length: len };
    }
    if (tok in TL_UNITS) {
      const val = TL_UNITS[tok];
      if (val >= 1 && val <= 9 && (tokens[idx + 1] === 'daan' || tokens[idx + 1] === 'daang')) {
        let total = val * 100;
        let len = 2;
        if (tokens[idx + len] === 'at') len += 1;
        const tail = parseNumberAt(tokens, idx + len, 'tl');
        if (tail && tail.value > 0 && tail.value < 100) {
          total += tail.value;
          len += tail.length;
        }
        return { value: total, length: len };
      }
      if (val >= 20 && val <= 90 && val % 10 === 0) {
        const next = tokens[idx + 1];
        if (next && next in TL_UNITS && TL_UNITS[next] >= 1 && TL_UNITS[next] <= 9) {
          return { value: val + TL_UNITS[next], length: 2 };
        }
      }
      return { value: val, length: 1 };
    }
  }

  return null;
}

function getBookChapterCount(bible, bookIndex) {
  if (!bible || !Array.isArray(bible.books) || !bible.books[bookIndex]) return 0;
  return Array.isArray(bible.books[bookIndex].chapters) ? bible.books[bookIndex].chapters.length : 0;
}

function getChapterVerseCount(bible, bookIndex, chapter) {
  if (!bible || !Array.isArray(bible.books) || !bible.books[bookIndex]) return 0;
  const ch = bible.books[bookIndex].chapters[chapter - 1];
  return Array.isArray(ch) ? ch.length : 0;
}

function isValidRef(bible, ref) {
  if (!ref || ref.bookIndex < 0 || ref.bookIndex >= BOOKS.length) return false;
  if (!Number.isInteger(ref.chapter) || ref.chapter < 1) return false;
  if (!Number.isInteger(ref.startVerse) || ref.startVerse < 1) return false;
  if (ref.endVerse !== null && (!Number.isInteger(ref.endVerse) || ref.endVerse < ref.startVerse)) return false;

  if (!bible) return true;
  const chCount = getBookChapterCount(bible, ref.bookIndex);
  if (chCount === 0 || ref.chapter > chCount) return false;
  const vCount = getChapterVerseCount(bible, ref.bookIndex, ref.chapter);
  if (vCount === 0 || ref.startVerse > vCount) return false;
  if (ref.endVerse !== null && ref.endVerse > vCount) return false;
  return true;
}

function buildRefKey(ref) {
  if (!ref) return '';
  return `${ref.bookIndex}:${ref.chapter}:${ref.startVerse}:${ref.endVerse === null ? 'all' : ref.endVerse}`;
}

function buildCandidate(ref, confidence, sourceText, bible) {
  const book = BOOKS[ref.bookIndex].name;
  const fullRef = {
    book,
    bookIndex: ref.bookIndex,
    chapter: ref.chapter,
    startVerse: ref.startVerse,
    endVerse: ref.endVerse,
  };
  let previewText = '';
  if (bible) {
    const res = lookupVerses(bible, fullRef);
    if (!res.ok) return null;
    previewText = res.verses.slice(0, 3).map((v) => `${v.verse} ${v.text}`).join(' ');
    if (res.verses.length > 3) previewText += ' …';
  }
  return {
    ...fullRef,
    reference: formatReference(fullRef),
    key: buildRefKey(fullRef),
    confidence: Math.round(Math.min(1, Math.max(0, confidence)) * 100) / 100,
    previewText,
    sourceText,
  };
}

function generateAlternatives(primary, bible) {
  const alts = [];
  const seen = new Set([buildRefKey(primary)]);

  const pushAlt = (chapter, startVerse, endVerse, conf) => {
    const ref = {
      bookIndex: primary.bookIndex,
      chapter,
      startVerse,
      endVerse: endVerse === startVerse ? startVerse : endVerse,
    };
    const key = buildRefKey(ref);
    if (seen.has(key)) return;
    if (!isValidRef(bible, ref)) return;
    seen.add(key);
    const cand = buildCandidate(ref, conf, primary.sourceText, bible);
    if (cand) alts.push(cand);
  };

  if (primary.endVerse !== null) {
    // Dropped second digit of verse (e.g. Romans 8:28 -> Romans 8:2)
    if (primary.startVerse >= 10) {
      pushAlt(primary.chapter, Math.floor(primary.startVerse / 10), Math.floor(primary.startVerse / 10), Math.max(0.3, primary.confidence - 0.25));
    }
    // Misheard chapter +10 (e.g. Romans 8:28 -> Romans 18:28 if valid)
    pushAlt(primary.chapter + 10, primary.startVerse, primary.endVerse, Math.max(0.25, primary.confidence - 0.35));
    // Adjacent verse fallback
    pushAlt(primary.chapter, primary.startVerse + 1, primary.startVerse + 1, Math.max(0.2, primary.confidence - 0.3));
  }

  return alts.slice(0, 3);
}

/**
 * Detect ranked Bible reference candidates from a preacher's transcript line.
 *
 * @param {string} transcript
 * @param {object} [options]
 * @param {object|null} [options.bible] - normalized Bible object for range validation & preview text
 * @param {number} [options.threshold] - minimum confidence (default 0.65)
 * @param {string} [options.language] - 'en' | 'tl' | 'both' (default 'both')
 * @returns {{ detected: boolean, transcript: string, candidates: Array<object>, top: object|null }}
 */
function detectReferences(transcript, { bible = null, threshold = DEFAULT_THRESHOLD, language = 'both' } = {}) {
  const raw = String(transcript || '').trim();
  if (!raw) return { detected: false, transcript: raw, candidates: [], top: null };

  const cue = hasCuePhrase(raw);
  const norm = normalizeTranscript(raw);
  if (!norm) return { detected: false, transcript: raw, candidates: [], top: null };

  const tokens = normalizeOrdinals(norm.split(' ').filter(Boolean));
  const candidates = [];
  const seenKeys = new Set();

  for (let i = 0; i < tokens.length; i += 1) {
    let matchedBook = null;
    for (const bp of BOOK_PHRASES) {
      const bpTokens = bp.phrase.split(' ');
      if (i + bpTokens.length > tokens.length) continue;
      let ok = true;
      for (let j = 0; j < bpTokens.length; j += 1) {
        if (tokens[i + j] !== bpTokens[j]) {
          ok = false;
          break;
        }
      }
      if (ok) {
        matchedBook = { bookIndex: bp.bookIndex, length: bpTokens.length, phrase: bp.phrase };
        break;
      }
    }
    if (!matchedBook) continue;

    let pos = i + matchedBook.length;
    if (pos >= tokens.length) continue;

    // Case 1: compact "3:16" or "3:16-18" right after book
    const colonMatch = tokens[pos].match(/^(\d{1,3}):(\d{1,3})(?:-(\d{1,3}))?$/);
    if (colonMatch) {
      const chapter = Number.parseInt(colonMatch[1], 10);
      const startVerse = Number.parseInt(colonMatch[2], 10);
      const endVerse = colonMatch[3] ? Number.parseInt(colonMatch[3], 10) : startVerse;
      let confidence = cue ? 0.96 : 0.88;
      if (pos + 1 < tokens.length && RANGE_WORDS.has(tokens[pos + 1])) {
        const endTok = parseNumberAt(tokens, pos + 2, language);
        if (endTok && endTok.value >= startVerse) {
          const ref = { bookIndex: matchedBook.bookIndex, chapter, startVerse, endVerse: endTok.value };
          if (isValidRef(bible, ref) && !seenKeys.has(buildRefKey(ref))) {
            seenKeys.add(buildRefKey(ref));
            const cand = buildCandidate(ref, confidence, raw, bible);
            if (cand) candidates.push(cand);
          }
          i = pos + 1 + endTok.length;
          continue;
        }
      }
      const ref = { bookIndex: matchedBook.bookIndex, chapter, startVerse, endVerse };
      if (isValidRef(bible, ref) && !seenKeys.has(buildRefKey(ref))) {
        seenKeys.add(buildRefKey(ref));
        const cand = buildCandidate(ref, confidence, raw, bible);
        if (cand) candidates.push(cand);
      }
      i = pos;
      continue;
    }

    // Case 2: optional "chapter" / "kabanata" word
    let hadChapterWord = false;
    if (CHAPTER_WORDS.has(tokens[pos])) {
      hadChapterWord = true;
      pos += 1;
    }

    const chParsed = parseNumberAt(tokens, pos, language);
    if (!chParsed || chParsed.value < 1) continue;
    const chapter = chParsed.value;
    pos += chParsed.length;

    // Optional "verse" / "verses" / "talata" / "bersikulo" word
    let hadVerseWord = false;
    if (pos < tokens.length && VERSE_WORDS.has(tokens[pos])) {
      hadVerseWord = true;
      pos += 1;
    }

    // Check for range token like "16-18" right after chapter wordless (rare)
    let startVerse = 1;
    let endVerse = null;
    if (pos < tokens.length) {
      const rangeDash = tokens[pos].match(/^(\d{1,3})-(\d{1,3})$/);
      if (rangeDash && (hadVerseWord || hadChapterWord)) {
        startVerse = Number.parseInt(rangeDash[1], 10);
        endVerse = Number.parseInt(rangeDash[2], 10);
        pos += 1;
      } else {
        const vParsed = parseNumberAt(tokens, pos, language);
        if (vParsed && vParsed.value >= 1) {
          startVerse = vParsed.value;
          endVerse = startVerse;
          pos += vParsed.length;

          // Check for "to N" / "through N" / "hanggang N"
          if (pos < tokens.length && RANGE_WORDS.has(tokens[pos])) {
            const vEnd = parseNumberAt(tokens, pos + 1, language);
            if (vEnd && vEnd.value >= startVerse) {
              endVerse = vEnd.value;
              pos += 1 + vEnd.length;
            }
          }
        }
      }
    }

    // Confidence scoring
    let confidence = 0.45;
    if (hadChapterWord && hadVerseWord) confidence = 0.92;
    else if (hadChapterWord && endVerse !== null) confidence = 0.85;
    else if (hadChapterWord) confidence = 0.78;
    else if (hadVerseWord && endVerse !== null) confidence = 0.84;
    else if (endVerse !== null) confidence = 0.72; // e.g. "John three sixteen" / "Juan 3 16"
    else if (cue) confidence = 0.72; // e.g. "turn to Psalms 23"

    if (cue) confidence += 0.08;
    if (matchedBook.phrase === 'awit' || matchedBook.phrase === 'roma' || matchedBook.phrase === 'juan') {
      confidence = Math.min(1, confidence + 0.02);
    }

    const ref = { bookIndex: matchedBook.bookIndex, chapter, startVerse, endVerse };
    if (!isValidRef(bible, ref)) continue;

    const key = buildRefKey(ref);
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    const cand = buildCandidate(ref, confidence, raw, bible);
    if (cand) {
      candidates.push(cand);
      i = pos - 1;
    }
  }

  candidates.sort((a, b) => b.confidence - a.confidence);
  const passing = candidates.filter((c) => c.confidence >= threshold);

  if (passing.length === 0) {
    return { detected: false, transcript: raw, candidates: [], top: null };
  }

  const top = passing[0];
  const extras = passing.slice(1).filter((c) => c.key !== top.key);
  const altList = [...extras, ...generateAlternatives(top, bible)]
    .filter((c, idx, arr) => c.key !== top.key && arr.findIndex((x) => x.key === c.key) === idx)
    .slice(0, 3);

  top.alternatives = altList;
  return {
    detected: true,
    transcript: raw,
    candidates: [top, ...altList],
    top,
  };
}

/**
 * Resolve a book name or alias (English or Tagalog) to canonical index.
 */
function resolveBook(name) {
  return findBookIndex(name);
}

module.exports = {
  DEFAULT_THRESHOLD,
  DEFAULT_DEDUPE_WINDOW_MS,
  detectReferences,
  hasCuePhrase,
  normalizeTranscript,
  isValidRef,
  buildRefKey,
  resolveBook,
};
