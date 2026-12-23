'use strict';

// Single source of truth for the 66 canonical Protestant Bible books
// with English and Tagalog names and common abbreviations.
const BOOKS = [
  { name: 'Genesis', tl: 'Genesis', aliases: ['gen', 'ge', 'gn', 'henes'] },
  { name: 'Exodus', tl: 'Exodo', aliases: ['exod', 'exo', 'ex', 'exodo'] },
  { name: 'Leviticus', tl: 'Levitico', aliases: ['lev', 'le', 'lv', 'levitico', 'lebitico'] },
  { name: 'Numbers', tl: 'Mga Bilang', aliases: ['num', 'nu', 'nm', 'nb', 'mga bilang', 'bilang'] },
  { name: 'Deuteronomy', tl: 'Deuteronomio', aliases: ['deut', 'deu', 'dt', 'deuteronomio'] },
  { name: 'Joshua', tl: 'Josue', aliases: ['josh', 'jos', 'jsh', 'josue'] },
  { name: 'Judges', tl: 'Mga Hukom', aliases: ['judg', 'jdg', 'jg', 'jdgs', 'mga hukom', 'hukom'] },
  { name: 'Ruth', tl: 'Rut', aliases: ['ruth', 'rth', 'ru', 'rut'] },
  { name: '1 Samuel', tl: '1 Samuel', aliases: ['1 sam', '1sam', '1sa', '1 sm', '1sm', '1s'] },
  { name: '2 Samuel', tl: '2 Samuel', aliases: ['2 sam', '2sam', '2sa', '2 sm', '2sm', '2s'] },
  { name: '1 Kings', tl: '1 Mga Hari', aliases: ['1 kgs', '1kgs', '1ki', '1 ki', '1k', '1 mga hari', '1 hari'] },
  { name: '2 Kings', tl: '2 Mga Hari', aliases: ['2 kgs', '2kgs', '2ki', '2 ki', '2k', '2 mga hari', '2 hari'] },
  { name: '1 Chronicles', tl: '1 Mga Cronica', aliases: ['1 chr', '1chr', '1ch', '1 ch', '1chron', '1 mga cronica', '1 cronica'] },
  { name: '2 Chronicles', tl: '2 Mga Cronica', aliases: ['2 chr', '2chr', '2ch', '2 ch', '2chron', '2 mga cronica', '2 cronica'] },
  { name: 'Ezra', tl: 'Esdras', aliases: ['ezra', 'ezr', 'ez', 'esdras'] },
  { name: 'Nehemiah', tl: 'Nehemias', aliases: ['neh', 'ne', 'nehemias'] },
  { name: 'Esther', tl: 'Ester', aliases: ['esth', 'est', 'es', 'ester'] },
  { name: 'Job', tl: 'Job', aliases: ['job', 'jb'] },
  { name: 'Psalms', tl: 'Mga Awit', aliases: ['psalm', 'psalms', 'psa', 'ps', 'pslm', 'pss', 'mga awit', 'awit'] },
  { name: 'Proverbs', tl: 'Mga Kawikaan', aliases: ['prov', 'pro', 'prv', 'pr', 'mga kawikaan', 'kawikaan', 'kaw'] },
  { name: 'Ecclesiastes', tl: 'Eclesiastes', aliases: ['eccl', 'ecc', 'ec', 'qoh', 'eclesiastes', 'mangangaral'] },
  { name: 'Song of Solomon', tl: 'Awit ng mga Awit', aliases: ['song', 'sos', 'so', 'cant', 'song of songs', 'awit ng mga awit', 'awit ni salomon'] },
  { name: 'Isaiah', tl: 'Isaias', aliases: ['isa', 'is', 'isaias'] },
  { name: 'Jeremiah', tl: 'Jeremias', aliases: ['jer', 'je', 'jr', 'jeremias'] },
  { name: 'Lamentations', tl: 'Mga Panaghoy', aliases: ['lam', 'la', 'mga panaghoy', 'panaghoy'] },
  { name: 'Ezekiel', tl: 'Ezekiel', aliases: ['ezek', 'eze', 'ezk', 'ezekiel'] },
  { name: 'Daniel', tl: 'Daniel', aliases: ['dan', 'da', 'dn', 'daniel'] },
  { name: 'Hosea', tl: 'Oseas', aliases: ['hos', 'ho', 'oseas'] },
  { name: 'Joel', tl: 'Joel', aliases: ['joel', 'joe', 'jl'] },
  { name: 'Amos', tl: 'Amos', aliases: ['amos', 'amo', 'am'] },
  { name: 'Obadiah', tl: 'Obadias', aliases: ['obad', 'oba', 'ob', 'obadias'] },
  { name: 'Jonah', tl: 'Jonas', aliases: ['jonah', 'jon', 'jnh', 'jonas'] },
  { name: 'Micah', tl: 'Mikas', aliases: ['mic', 'mc', 'mikas', 'miqueas'] },
  { name: 'Nahum', tl: 'Nahum', aliases: ['nah', 'na', 'nahum'] },
  { name: 'Habakkuk', tl: 'Habacuc', aliases: ['hab', 'hb', 'habacuc', 'habakuk'] },
  { name: 'Zephaniah', tl: 'Sofonias', aliases: ['zeph', 'zep', 'zp', 'sofonias'] },
  { name: 'Haggai', tl: 'Ageo', aliases: ['hag', 'hg', 'ageo', 'hagai'] },
  { name: 'Zechariah', tl: 'Zacarias', aliases: ['zech', 'zec', 'zc', 'zacarias'] },
  { name: 'Malachi', tl: 'Malakias', aliases: ['mal', 'ml', 'malakias', 'malaquias'] },
  { name: 'Matthew', tl: 'Mateo', aliases: ['matt', 'mat', 'mt', 'mateo'] },
  { name: 'Mark', tl: 'Marcos', aliases: ['mark', 'mrk', 'mk', 'mr', 'marcos'] },
  { name: 'Luke', tl: 'Lucas', aliases: ['luke', 'luk', 'lk', 'lucas'] },
  { name: 'John', tl: 'Juan', aliases: ['john', 'jhn', 'joh', 'jn', 'juan'] },
  { name: 'Acts', tl: 'Mga Gawa', aliases: ['acts', 'act', 'ac', 'mga gawa', 'gawa'] },
  { name: 'Romans', tl: 'Mga Taga-Roma', aliases: ['rom', 'ro', 'rm', 'mga taga-roma', 'taga-roma', 'roma'] },
  { name: '1 Corinthians', tl: '1 Mga Taga-Corinto', aliases: ['1 cor', '1cor', '1co', '1 co', '1 corinto', '1corinto', '1 mga taga-corinto', '1 taga-corinto'] },
  { name: '2 Corinthians', tl: '2 Mga Taga-Corinto', aliases: ['2 cor', '2cor', '2co', '2 co', '2 corinto', '2corinto', '2 mga taga-corinto', '2 taga-corinto'] },
  { name: 'Galatians', tl: 'Mga Taga-Galacia', aliases: ['gal', 'ga', 'mga taga-galacia', 'taga-galacia', 'galacia'] },
  { name: 'Ephesians', tl: 'Mga Taga-Efeso', aliases: ['eph', 'ephes', 'ep', 'mga taga-efeso', 'taga-efeso', 'efeso'] },
  { name: 'Philippians', tl: 'Mga Taga-Filipos', aliases: ['phil', 'php', 'pp', 'mga taga-filipos', 'taga-filipos', 'filipos'] },
  { name: 'Colossians', tl: 'Mga Taga-Colosas', aliases: ['col', 'co', 'mga taga-colosas', 'taga-colosas', 'colosas'] },
  { name: '1 Thessalonians', tl: '1 Mga Taga-Tesalonica', aliases: ['1 thess', '1thess', '1 thes', '1thes', '1th', '1 th', '1 tesalonica', '1 mga taga-tesalonica', '1 taga-tesalonica'] },
  { name: '2 Thessalonians', tl: '2 Mga Taga-Tesalonica', aliases: ['2 thess', '2thess', '2 thes', '2thes', '2th', '2 th', '2 tesalonica', '2 mga taga-tesalonica', '2 taga-tesalonica'] },
  { name: '1 Timothy', tl: '1 Timoteo', aliases: ['1 tim', '1tim', '1ti', '1 ti', '1 timoteo', '1timoteo'] },
  { name: '2 Timothy', tl: '2 Timoteo', aliases: ['2 tim', '2tim', '2ti', '2 ti', '2 timoteo', '2timoteo'] },
  { name: 'Titus', tl: 'Tito', aliases: ['tit', 'ti', 'tito'] },
  { name: 'Philemon', tl: 'Filemon', aliases: ['phlm', 'phm', 'pm', 'filemon'] },
  { name: 'Hebrews', tl: 'Mga Hebreo', aliases: ['heb', 'he', 'mga hebreo', 'hebreo'] },
  { name: 'James', tl: 'Santiago', aliases: ['jas', 'jm', 'santiago', 'sant'] },
  { name: '1 Peter', tl: '1 Pedro', aliases: ['1 pet', '1pet', '1pe', '1 pe', '1pt', '1p', '1 pedro', '1pedro'] },
  { name: '2 Peter', tl: '2 Pedro', aliases: ['2 pet', '2pet', '2pe', '2 pe', '2pt', '2p', '2 pedro', '2pedro'] },
  { name: '1 John', tl: '1 Juan', aliases: ['1 john', '1john', '1 jn', '1jn', '1 jhn', '1jhn', '1 juan', '1juan'] },
  { name: '2 John', tl: '2 Juan', aliases: ['2 john', '2john', '2 jn', '2jn', '2 jhn', '2jhn', '2 juan', '2juan'] },
  { name: '3 John', tl: '3 Juan', aliases: ['3 john', '3john', '3 jn', '3jn', '3 jhn', '3jhn', '3 juan', '3juan'] },
  { name: 'Jude', tl: 'Judas', aliases: ['jude', 'jud', 'jd', 'judas'] },
  { name: 'Revelation', tl: 'Pahayag', aliases: ['rev', 're', 'apoc', 'pahayag', 'apocalipsis'] },
];

function normalizeBookKey(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/\./g, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const BOOK_INDEX = new Map();
BOOKS.forEach((book, index) => {
  const keys = [book.name, book.tl, ...book.aliases];
  for (const key of keys) {
    BOOK_INDEX.set(normalizeBookKey(key), index);
  }
});

/**
 * Resolve a book name or abbreviation (EN or Tagalog) to its canonical index (0..65).
 * Returns -1 if not found.
 */
function findBookIndex(rawName) {
  const key = normalizeBookKey(rawName);
  if (!key) return -1;
  if (BOOK_INDEX.has(key)) return BOOK_INDEX.get(key);
  // Try removing spaces for compact forms like "1cor" or "1jn".
  const compact = key.replace(/\s+/g, '');
  if (BOOK_INDEX.has(compact)) return BOOK_INDEX.get(compact);
  return -1;
}

module.exports = { BOOKS, findBookIndex, normalizeBookKey };
