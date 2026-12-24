// Fast Bible lookup: "jn 3:16", "john 3 16", "1 cor 13:4-7", "Juan 3:16", "Mga Taga-Efeso 2:8-9" -> { book (1-66), chapter, verses }
// Works offline and independent of the active translation, because it uses the standard book numbers.

// normalized alias -> book number. Normalizing: lowercase, no punctuation, the words "mga", "ng", "taga", "ni" removed, "1 cor" == "1cor".
const ALIASES: Record<number, string[]> = {
    1: ["genesis", "gen", "ge", "gn"],
    2: ["exodus", "exodo", "ex", "exod"],
    3: ["leviticus", "levitico", "lev", "le"],
    4: ["numbers", "bilang", "num", "nu", "nm"],
    5: ["deuteronomy", "deuteronomio", "deut", "dt"],
    6: ["joshua", "josue", "josh", "jos"],
    7: ["judges", "hukom", "judg", "jdg", "jg"],
    8: ["ruth", "ru"],
    9: ["1samuel", "1sam", "1sa", "1sm"],
    10: ["2samuel", "2sam", "2sa", "2sm"],
    11: ["1kings", "1hari", "1ki", "1kgs"],
    12: ["2kings", "2hari", "2ki", "2kgs"],
    13: ["1chronicles", "1cronica", "1chron", "1chr", "1ch"],
    14: ["2chronicles", "2cronica", "2chron", "2chr", "2ch"],
    15: ["ezra", "ezr"],
    16: ["nehemiah", "nehemias", "neh", "ne"],
    17: ["esther", "est", "es"],
    18: ["job", "jb"],
    19: ["psalms", "psalm", "awit", "ps", "psa", "pslm"],
    20: ["proverbs", "kawikaan", "prov", "pr", "pro"],
    21: ["ecclesiastes", "eclesiastes", "eccl", "ecc", "ec"],
    22: ["song of solomon", "song of songs", "awit awit", "song", "sos", "ss", "sg"],
    23: ["isaiah", "isaias", "isa", "is"],
    24: ["jeremiah", "jeremias", "jer", "je"],
    25: ["lamentations", "panaghoy", "lam", "la"],
    26: ["ezekiel", "eze", "ezek", "ezk"],
    27: ["daniel", "dan", "da", "dn"],
    28: ["hosea", "oseas", "hos", "ho"],
    29: ["joel", "joe", "jl"],
    30: ["amos", "am"],
    31: ["obadiah", "obadias", "obad", "ob"],
    32: ["jonah", "jonas", "jon", "jnh"],
    33: ["micah", "mikas", "mic", "mi"],
    34: ["nahum", "nah", "na"],
    35: ["habakkuk", "hab", "hb"],
    36: ["zephaniah", "zefanias", "zeph", "zep"],
    37: ["haggai", "hagai", "hag", "hg"],
    38: ["zechariah", "zacarias", "zech", "zec"],
    39: ["malachi", "malakias", "mal", "ml"],
    40: ["matthew", "mateo", "matt", "mt"],
    41: ["mark", "marcos", "mk", "mr"],
    42: ["luke", "lucas", "lk", "lu"],
    43: ["john", "juan", "jn", "jhn", "joh"],
    44: ["acts", "gawa", "ac"],
    45: ["romans", "roma", "rom", "ro", "rm"],
    46: ["1corinthians", "1corinto", "1cor", "1co"],
    47: ["2corinthians", "2corinto", "2cor", "2co"],
    48: ["galatians", "galacia", "gal", "ga"],
    49: ["ephesians", "efeso", "eph", "ep"],
    50: ["philippians", "filipos", "phil", "php", "pp"],
    51: ["colossians", "colosas", "col"],
    52: ["1thessalonians", "1tesalonica", "1thess", "1thes", "1th"],
    53: ["2thessalonians", "2tesalonica", "2thess", "2thes", "2th"],
    54: ["1timothy", "1timoteo", "1tim", "1ti"],
    55: ["2timothy", "2timoteo", "2tim", "2ti"],
    56: ["titus", "tito", "tit"],
    57: ["philemon", "filemon", "philem", "phm"],
    58: ["hebrews", "hebreo", "heb"],
    59: ["james", "santiago", "jas", "jm"],
    60: ["1peter", "1pedro", "1pet", "1pe", "1pt"],
    61: ["2peter", "2pedro", "2pet", "2pe", "2pt"],
    62: ["1john", "1juan", "1jn", "1jhn"],
    63: ["2john", "2juan", "2jn", "2jhn"],
    64: ["3john", "3juan", "3jn", "3jhn"],
    65: ["jude", "judas", "jud"],
    66: ["revelation", "revelations", "pahayag", "apocalipsis", "rev", "re", "rv"]
}

const ROMAN: Record<string, string> = { i: "1", ii: "2", iii: "3", "1st": "1", "2nd": "2", "3rd": "3" }
const FILLER = new Set(["mga", "ng", "taga", "ni", "book", "of", "the", "ang"])

const normalize = (text: string) => {
    const words = text
        .toLowerCase()
        .replace(/[^a-z0-9\u00f1 ]+/g, " ") // "taga-efeso" -> "taga efeso"
        .split(/\s+/)
        .filter(Boolean)
    const first = ROMAN[words[0]]
    if (first) words[0] = first
    // "song of songs" / "awit ng mga awit" keep their meaning after filler is removed from both sides
    const kept = words.filter((w) => !FILLER.has(w) || w === "of")
    return kept.join(" ").replace(/^([123]) /, "$1")
}

const lookup = new Map<string, number>()
for (const [id, names] of Object.entries(ALIASES)) for (const name of names) lookup.set(normalize(name), Number(id))

export function findBook(text: string): number | null {
    const key = normalize(text)
    if (!key) return null
    const exact = lookup.get(key)
    if (exact) return exact

    // unique prefix: "revel", "ephes", "1 thess" (needs 2+ letters)
    if (key.replace(/^[123]/, "").length < 2) return null
    const books = new Set<number>()
    for (const [alias, id] of lookup) if (alias.startsWith(key)) books.add(id)
    return books.size === 1 ? [...books][0] : null
}

export interface BibleQuery {
    book: number
    chapter: number
    verses: number[] // empty = whole chapter
}

export function parseBibleQuery(text: string): BibleQuery | null {
    const clean = text.trim().replace(/\s+/g, " ")
    // book name (may start with 1/2/3 or I/II/III), chapter, then optional verse and verse range
    const match = clean.match(/^((?:[123]|i{1,3})\s*)?([a-z\u00f1][a-z\u00f1 .\-]*?)\s*(\d{1,3})(?:\s*[:.,\s]\s*(\d{1,3})(?:\s*[-\u2013]\s*(\d{1,3}))?)?$/i)
    if (!match) return null

    const [, num, name, chapterStr, startStr, endStr] = match
    const book = findBook(`${num || ""}${name}`.trim())
    if (!book) return null

    const chapter = Number(chapterStr)
    if (!chapter) return null
    if (!startStr) return { book, chapter, verses: [] }

    const start = Number(startStr)
    const end = endStr ? Number(endStr) : start
    if (!start || end < start || end - start > 175) return null
    return { book, chapter, verses: Array.from({ length: end - start + 1 }, (_, i) => start + i) }
}

// next / previous verse from the current selection (verse numbers, not translation specific), never below 1
export function stepVerse(query: BibleQuery, direction: 1 | -1, lastVerse = 176): BibleQuery {
    const current = query.verses.length ? query.verses[direction === 1 ? query.verses.length - 1 : 0] : 0
    const next = Math.min(Math.max(current + direction, 1), lastVerse)
    return { ...query, verses: [next] }
}
