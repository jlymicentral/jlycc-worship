// Pure zero-dependency Bible reference detector for live sermon audio transcripts.
// Ported from My Worship src/core/books.js + src/core/listen-detector.js.
import { SPANISH_COMPOUND_WORDS, SPANISH_HUNDRED_WORDS, SPANISH_TEEN_WORDS, SPANISH_TENS_WORDS, SPANISH_UNIT_WORDS } from "../../../ai/scripture/numberDictionary.ts"

export type ListenLanguage = "en" | "tl" | "both" | "es" | "en-es"

const isSpanish = (language: ListenLanguage) => language === "es" || language === "en-es"

// language for the speech engine; undefined keeps the engine's own setting
export function sttLanguage(language: ListenLanguage): "es" | "auto" | undefined {
    if (language === "es") return "es"
    return language === "en-es" ? "auto" : undefined
}

// live autopilot has always listened for English and Tagalog together
export function detectionLanguage(language: ListenLanguage): ListenLanguage {
    return isSpanish(language) ? language : "both"
}

export interface BibleBookEntry {
    name: string
    tl: string
    aliases: string[]
    es: string[] // Spanish names, matched only when Spanish is selected
}

export interface DetectedReference {
    book: string
    bookIndex: number
    chapter: number
    startVerse: number
    endVerse: number | null
    reference: string
    key: string
    confidence: number
    sourceText: string
    bareTagalogLoan?: boolean
    alternatives?: DetectedReference[]
}

export interface DetectResult {
    detected: boolean
    transcript: string
    candidates: DetectedReference[]
    top: DetectedReference | null
}

export const DEFAULT_THRESHOLD = 0.65
export const DEFAULT_DEDUPE_WINDOW_MS = 60 * 1000

export const BOOKS: BibleBookEntry[] = [
    { name: "Genesis", tl: "Genesis", aliases: ["gen", "ge", "gn", "henes"], es: ["génesis"] },
    { name: "Exodus", tl: "Exodo", aliases: ["exod", "exo", "ex", "exodo"], es: ["éxodo"] },
    { name: "Leviticus", tl: "Levitico", aliases: ["lev", "le", "lv", "levitico", "lebitico"], es: ["levítico"] },
    { name: "Numbers", tl: "Mga Bilang", aliases: ["num", "nu", "nm", "nb", "mga bilang", "bilang"], es: ["números"] },
    { name: "Deuteronomy", tl: "Deuteronomio", aliases: ["deut", "deu", "dt", "deuteronomio"], es: ["deuteronomio"] },
    { name: "Joshua", tl: "Josue", aliases: ["josh", "jos", "jsh", "josue"], es: ["josué"] },
    { name: "Judges", tl: "Mga Hukom", aliases: ["judg", "jdg", "jg", "jdgs", "mga hukom", "hukom"], es: ["jueces"] },
    { name: "Ruth", tl: "Rut", aliases: ["ruth", "rth", "ru", "rut"], es: ["rut"] },
    { name: "1 Samuel", tl: "1 Samuel", aliases: ["1 sam", "1sam", "1sa", "1 sm", "1sm", "1s"], es: ["1 samuel"] },
    { name: "2 Samuel", tl: "2 Samuel", aliases: ["2 sam", "2sam", "2sa", "2 sm", "2sm", "2s"], es: ["2 samuel"] },
    { name: "1 Kings", tl: "1 Mga Hari", aliases: ["1 kgs", "1kgs", "1ki", "1 ki", "1k", "1 mga hari", "1 hari"], es: ["1 reyes"] },
    { name: "2 Kings", tl: "2 Mga Hari", aliases: ["2 kgs", "2kgs", "2ki", "2 ki", "2k", "2 mga hari", "2 hari"], es: ["2 reyes"] },
    { name: "1 Chronicles", tl: "1 Mga Cronica", aliases: ["1 chr", "1chr", "1ch", "1 ch", "1chron", "1 mga cronica", "1 cronica"], es: ["1 crónicas"] },
    { name: "2 Chronicles", tl: "2 Mga Cronica", aliases: ["2 chr", "2chr", "2ch", "2 ch", "2chron", "2 mga cronica", "2 cronica"], es: ["2 crónicas"] },
    { name: "Ezra", tl: "Esdras", aliases: ["ezra", "ezr", "ez", "esdras"], es: ["esdras"] },
    { name: "Nehemiah", tl: "Nehemias", aliases: ["neh", "ne", "nehemias"], es: ["nehemías"] },
    { name: "Esther", tl: "Ester", aliases: ["esth", "est", "es", "ester"], es: ["ester"] },
    { name: "Job", tl: "Job", aliases: ["job", "jb"], es: ["job"] },
    { name: "Psalms", tl: "Mga Awit", aliases: ["psalm", "psalms", "psa", "ps", "pslm", "pss", "mga awit", "awit"], es: ["salmos", "salmo"] },
    { name: "Proverbs", tl: "Mga Kawikaan", aliases: ["prov", "pro", "prv", "pr", "mga kawikaan", "kawikaan", "kaw"], es: ["proverbios"] },
    { name: "Ecclesiastes", tl: "Eclesiastes", aliases: ["eccl", "ecc", "ec", "qoh", "eclesiastes", "mangangaral"], es: ["eclesiastés"] },
    { name: "Song of Solomon", tl: "Awit ng mga Awit", aliases: ["song", "sos", "so", "cant", "song of songs", "awit ng mga awit", "awit ni salomon"], es: ["cantares", "cantar de los cantares"] },
    { name: "Isaiah", tl: "Isaias", aliases: ["isa", "is", "isaias"], es: ["isaías"] },
    { name: "Jeremiah", tl: "Jeremias", aliases: ["jer", "je", "jr", "jeremias"], es: ["jeremías"] },
    { name: "Lamentations", tl: "Mga Panaghoy", aliases: ["lam", "la", "mga panaghoy", "panaghoy"], es: ["lamentaciones"] },
    { name: "Ezekiel", tl: "Ezekiel", aliases: ["ezek", "eze", "ezk", "ezekiel"], es: ["ezequiel"] },
    { name: "Daniel", tl: "Daniel", aliases: ["dan", "da", "dn", "daniel"], es: ["daniel"] },
    { name: "Hosea", tl: "Oseas", aliases: ["hos", "ho", "oseas"], es: ["oseas"] },
    { name: "Joel", tl: "Joel", aliases: ["joel", "joe", "jl"], es: ["joel"] },
    { name: "Amos", tl: "Amos", aliases: ["amos", "amo", "am"], es: ["amós"] },
    { name: "Obadiah", tl: "Obadias", aliases: ["obad", "oba", "ob", "obadias"], es: ["abdías"] },
    { name: "Jonah", tl: "Jonas", aliases: ["jonah", "jon", "jnh", "jonas"], es: ["jonás"] },
    { name: "Micah", tl: "Mikas", aliases: ["mic", "mc", "mikas", "miqueas"], es: ["miqueas"] },
    { name: "Nahum", tl: "Nahum", aliases: ["nah", "na", "nahum"], es: ["nahúm"] },
    { name: "Habakkuk", tl: "Habacuc", aliases: ["hab", "hb", "habacuc", "habakuk"], es: ["habacuc"] },
    { name: "Zephaniah", tl: "Sofonias", aliases: ["zeph", "zep", "zp", "sofonias"], es: ["sofonías"] },
    { name: "Haggai", tl: "Ageo", aliases: ["hag", "hg", "ageo", "hagai"], es: ["hageo", "ageo"] },
    { name: "Zechariah", tl: "Zacarias", aliases: ["zech", "zec", "zc", "zacarias"], es: ["zacarías"] },
    { name: "Malachi", tl: "Malakias", aliases: ["mal", "ml", "malakias", "malaquias"], es: ["malaquías"] },
    { name: "Matthew", tl: "Mateo", aliases: ["matt", "mat", "mt", "mateo"], es: ["mateo"] },
    { name: "Mark", tl: "Marcos", aliases: ["mark", "mrk", "mk", "mr", "marcos"], es: ["marcos"] },
    { name: "Luke", tl: "Lucas", aliases: ["luke", "luk", "lk", "lucas"], es: ["lucas"] },
    { name: "John", tl: "Juan", aliases: ["john", "jhn", "joh", "jn", "juan"], es: ["juan"] },
    { name: "Acts", tl: "Mga Gawa", aliases: ["acts", "act", "ac", "mga gawa", "gawa"], es: ["hechos", "hechos de los apóstoles"] },
    { name: "Romans", tl: "Mga Taga-Roma", aliases: ["rom", "ro", "rm", "mga taga-roma", "taga-roma", "roma"], es: ["romanos"] },
    { name: "1 Corinthians", tl: "1 Mga Taga-Corinto", aliases: ["1 cor", "1cor", "1co", "1 co", "1 corinto", "1corinto", "1 mga taga-corinto", "1 taga-corinto", "1 corinthian"], es: ["1 corintios"] },
    { name: "2 Corinthians", tl: "2 Mga Taga-Corinto", aliases: ["2 cor", "2cor", "2co", "2 co", "2 corinto", "2corinto", "2 mga taga-corinto", "2 taga-corinto", "2 corinthian"], es: ["2 corintios"] },
    { name: "Galatians", tl: "Mga Taga-Galacia", aliases: ["gal", "ga", "mga taga-galacia", "taga-galacia", "galacia", "galatian"], es: ["gálatas"] },
    { name: "Ephesians", tl: "Mga Taga-Efeso", aliases: ["eph", "ephes", "ep", "mga taga-efeso", "taga-efeso", "efeso", "ephesian", "efficients", "efficiens", "efficians"], es: ["efesios"] },
    { name: "Philippians", tl: "Mga Taga-Filipos", aliases: ["phil", "php", "pp", "mga taga-filipos", "taga-filipos", "filipos", "philippian", "filipians"], es: ["filipenses"] },
    { name: "Colossians", tl: "Mga Taga-Colosas", aliases: ["col", "co", "mga taga-colosas", "taga-colosas", "colosas", "colossian"], es: ["colosenses", "colocenses"] },
    { name: "1 Thessalonians", tl: "1 Mga Taga-Tesalonica", aliases: ["1 thess", "1thess", "1 thes", "1thes", "1th", "1 th", "1 tesalonica", "1 mga taga-tesalonica", "1 taga-tesalonica", "1 thessalonian"], es: ["1 tesalonicenses", "1 thesalonicenses"] },
    { name: "2 Thessalonians", tl: "2 Mga Taga-Tesalonica", aliases: ["2 thess", "2thess", "2 thes", "2thes", "2th", "2 th", "2 tesalonica", "2 mga taga-tesalonica", "2 taga-tesalonica", "2 thessalonian"], es: ["2 tesalonicenses", "2 thesalonicenses"] },
    { name: "1 Timothy", tl: "1 Timoteo", aliases: ["1 tim", "1tim", "1ti", "1 ti", "1 timoteo", "1timoteo"], es: ["1 timoteo"] },
    { name: "2 Timothy", tl: "2 Timoteo", aliases: ["2 tim", "2tim", "2ti", "2 ti", "2 timoteo", "2timoteo"], es: ["2 timoteo"] },
    { name: "Titus", tl: "Tito", aliases: ["tit", "ti", "tito"], es: ["tito"] },
    { name: "Philemon", tl: "Filemon", aliases: ["phlm", "phm", "pm", "filemon"], es: ["filemón"] },
    { name: "Hebrews", tl: "Mga Hebreo", aliases: ["heb", "he", "mga hebreo", "hebreo"], es: ["hebreos"] },
    { name: "James", tl: "Santiago", aliases: ["jas", "jm", "santiago", "sant"], es: ["santiago"] },
    { name: "1 Peter", tl: "1 Pedro", aliases: ["1 pet", "1pet", "1pe", "1 pe", "1pt", "1p", "1 pedro", "1pedro"], es: ["1 pedro"] },
    { name: "2 Peter", tl: "2 Pedro", aliases: ["2 pet", "2pet", "2pe", "2 pe", "2pt", "2p", "2 pedro", "2pedro"], es: ["2 pedro"] },
    { name: "1 John", tl: "1 Juan", aliases: ["1 john", "1john", "1 jn", "1jn", "1 jhn", "1jhn", "1 juan", "1juan"], es: ["1 juan"] },
    { name: "2 John", tl: "2 Juan", aliases: ["2 john", "2john", "2 jn", "2jn", "2 jhn", "2jhn", "2 juan", "2juan"], es: ["2 juan"] },
    { name: "3 John", tl: "3 Juan", aliases: ["3 john", "3john", "3 jn", "3jn", "3 jhn", "3jhn", "3 juan", "3juan"], es: ["3 juan"] },
    { name: "Jude", tl: "Judas", aliases: ["jude", "jud", "jd", "judas"], es: ["judas"] },
    { name: "Revelation", tl: "Pahayag", aliases: ["rev", "re", "apoc", "pahayag", "apocalipsis"], es: ["apocalipsis", "revelación"] }
]

export function normalizeBookKey(raw: unknown): string {
    return String(raw || "")
        .toLowerCase()
        .replace(/\./g, "")
        .replace(/[-_]+/g, " ")
        .replace(/\s+/g, " ")
        .trim()
}

const BOOK_INDEX = new Map<string, number>()
BOOKS.forEach((book, index) => {
    for (const key of [book.name, book.tl, ...book.aliases]) {
        BOOK_INDEX.set(normalizeBookKey(key), index)
    }
})

const stripAccents = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "")

const ALL_KNOWN_BOOK_KEYS = new Set<string>(BOOK_INDEX.keys())
BOOKS.forEach((book) => {
    for (const name of book.es) {
        ALL_KNOWN_BOOK_KEYS.add(normalizeBookKey(stripAccents(name)))
    }
})

export function isKnownBookAlias(rawName: unknown): boolean {
    const key = normalizeBookKey(rawName)
    if (!key) return false
    return ALL_KNOWN_BOOK_KEYS.has(key) || ALL_KNOWN_BOOK_KEYS.has(key.replace(/\s+/g, ""))
}

let learnedAliases: Array<{ phrase: string; bookIndex: number }> = []
let learnedAliasesMap: Record<string, number> = {}

export function setLearnedBookAliases(map: Record<string, number>): void {
    const nextMap: Record<string, number> = {}
    for (const [raw, idx] of Object.entries(map || {})) {
        const key = normalizeBookKey(raw)
        if (!key || !Number.isInteger(idx) || idx < 0 || idx >= BOOKS.length) continue
        nextMap[key] = idx
    }
    learnedAliasesMap = nextMap
    learnedAliases = Object.entries(nextMap)
        .sort((a, b) => b[0].length - a[0].length)
        .map(([phrase, bookIndex]) => ({ phrase, bookIndex }))
}

export function getLearnedBookAliases(): Record<string, number> {
    return { ...learnedAliasesMap }
}

function getActivePhrases(spanish: boolean): Array<{ phrase: string; bookIndex: number }> {
    const base = spanish ? SPANISH_PHRASES : BOOK_PHRASES
    if (learnedAliases.length === 0) return base
    return [...learnedAliases, ...base].sort((a, b) => b.phrase.length - a.phrase.length)
}

export function findBookIndex(rawName: unknown): number {
    const key = normalizeBookKey(rawName)
    if (!key) return -1
    if (BOOK_INDEX.has(key)) return BOOK_INDEX.get(key)!
    const compact = key.replace(/\s+/g, "")
    if (BOOK_INDEX.has(compact)) return BOOK_INDEX.get(compact)!
    return -1
}

export function formatReference(ref: { book: string; chapter: number; startVerse: number; endVerse: number | null }): string {
    if (ref.endVerse === null) return `${ref.book} ${ref.chapter}`
    if (ref.endVerse === ref.startVerse) return `${ref.book} ${ref.chapter}:${ref.startVerse}`
    return `${ref.book} ${ref.chapter}:${ref.startVerse}-${ref.endVerse}`
}

const CUE_PATTERNS: RegExp[] = [
    /\b(?:turn|open|go|flip|skip|head)\s+(?:your\s+bibles?\s+)?to\b/i,
    /\blet(?:'s| us)\s+(?:read|open|turn|look)\s+(?:from|to|at|in)?\b/i,
    /\bread(?:ing)?\s+from\b/i,
    /\blook\s+at\b/i,
    /\bbuksan\s+(?:po\s+)?natin(?:\s+(?:ang|sa))?\b/i,
    /\btayo\s+ay\s+pumunta\s+sa\b/i,
    /\bpumunta\s+(?:po\s+)?tayo\s+sa\b/i,
    /\bpumunta\s+sa\b/i,
    /\bbasahin\s+(?:po\s+)?natin(?:\s+(?:ang|sa))?\b/i,
    /\bt(?:i|in)gnan\s+(?:po\s+)?natin(?:\s+(?:ang|sa))?\b/i
]

// the engine writes "one Corinthians" for "first Corinthians". These books only exist numbered; John does not.
const NUMBERED = /\b(one|two|three) (?=(corinthians?|peter|timothy|thessalonians?|samuel|kings|chronicles|pedro|corinto|timoteo)\b)/g
const DIGIT: Record<string, string> = { one: "1 ", two: "2 ", three: "3 " }
export const applyNumbered = (text: string, pattern: RegExp = NUMBERED) => text.replace(pattern, (_, n: string) => DIGIT[n])

const ORDINAL_MAP = new Map<string, string>([
    ["first", "1"], ["1st", "1"], ["una", "1"], ["unang", "1"],
    ["second", "2"], ["2nd", "2"], ["ikalawa", "2"], ["ikalawang", "2"], ["pangalawa", "2"], ["pangalawang", "2"],
    ["third", "3"], ["3rd", "3"], ["ikatlo", "3"], ["ikatlong", "3"], ["pangatlo", "3"], ["pangatlong", "3"]
])

const EXTRA_BOOK_ALIASES = new Map<string, number>([
    ["psalm", 18], ["psalms", 18], ["awit", 18], ["mga awit", 18],
    ["proverb", 19], ["proverbs", 19], ["kawikaan", 19], ["mga kawikaan", 19],
    ["genesis", 0], ["henes", 0],
    ["exodus", 1], ["exodo", 1],
    ["romans", 44], ["roman", 44], ["romance", 44], ["roma", 44], ["mga taga roma", 44],
    ["john", 42], ["juan", 42],
    ["matthew", 39], ["mateo", 39],
    ["mark", 40], ["marcos", 40],
    ["luke", 41], ["lucas", 41],
    ["acts", 43], ["gawa", 43], ["mga gawa", 43],
    ["revelation", 65], ["revelations", 65], ["pahayag", 65],
    ["1 corinthians", 45], ["1 cor", 45], ["1 corinto", 45], ["1 mga taga corinto", 45],
    ["2 corinthians", 46], ["2 cor", 46], ["2 corinto", 46], ["2 mga taga corinto", 46],
    ["1 john", 61], ["1 juan", 61],
    ["2 john", 62], ["2 juan", 62],
    ["3 john", 63], ["3 juan", 63],
    ["1 timothy", 53], ["1 timoteo", 53],
    ["2 timothy", 54], ["2 timoteo", 54],
    ["1 peter", 59], ["1 pedro", 59],
    ["2 peter", 60], ["2 pedro", 60],
    ["1 thessalonians", 51], ["1 tesalonica", 51],
    ["2 thessalonians", 52], ["2 tesalonica", 52],
    ["1 samuel", 8], ["2 samuel", 9],
    ["1 kings", 10], ["1 hari", 10], ["1 mga hari", 10],
    ["2 kings", 11], ["2 hari", 11], ["2 mga hari", 11],
    ["1 chronicles", 12], ["1 cronica", 12], ["1 mga cronica", 12],
    ["2 chronicles", 13], ["2 cronica", 13], ["2 mga cronica", 13]
])

const BOOK_PHRASES = (() => {
    const map = new Map<string, number>()
    BOOKS.forEach((book, index) => {
        for (const raw of [book.name, book.tl, ...book.aliases]) {
            const k = normalizeBookKey(raw)
            if (k && k.length >= 3 && !map.has(k)) map.set(k, index)
        }
    })
    for (const [k, idx] of EXTRA_BOOK_ALIASES.entries()) {
        if (idx >= 0) map.set(normalizeBookKey(k), idx)
    }
    return Array.from(map.entries())
        .sort((a, b) => b[0].length - a[0].length)
        .map(([phrase, bookIndex]) => ({ phrase, bookIndex }))
})()

const SPANISH_PHRASES = (() => {
    const map = new Map(BOOK_PHRASES.map((b) => [b.phrase, b.bookIndex]))
    BOOKS.forEach((book, index) => book.es.forEach((name) => map.set(stripAccents(name), index)))
    return Array.from(map.entries())
        .sort((a, b) => b[0].length - a[0].length)
        .map(([phrase, bookIndex]) => ({ phrase, bookIndex }))
})()

const unaccented = (words: Record<string, number>) => new Map(Object.entries(words).map(([word, value]) => [stripAccents(word), value]))
const ES_SMALL = unaccented({ ...SPANISH_UNIT_WORDS, ...SPANISH_TEEN_WORDS, ...SPANISH_COMPOUND_WORDS })
const ES_TENS = unaccented(SPANISH_TENS_WORDS)
const ES_HUNDREDS = unaccented(SPANISH_HUNDRED_WORDS)
const ES_RANGE_WORDS = new Set(["a", "al", "hasta"])

// "primera de Corintios", "segundo libro de los Reyes", "1 a los Corintios" -> "1 corintios"
const ES_NUMBERED_STEMS = [...new Set(BOOKS.flatMap((b) => b.es).filter((n) => /^\d /.test(n)).map((n) => stripAccents(n.slice(2))))].join("|")
const ES_ORDINAL = new RegExp(`\\b(primer[oa]?|segund[oa]|tercer[oa]?|[123])\\s+(?:(?:libro|carta|epistola)\\s+)?(?:(?:de|del|a)\\s+)?(?:los\\s+)?(?=(?:${ES_NUMBERED_STEMS})\\b)`, "g")

function normalizeSpanish(norm: string): string {
    return norm
        .replace(/[¿¡]/g, "")
        .replace(ES_ORDINAL, (_, n: string) => `${n.startsWith("p") ? "1" : n.startsWith("s") ? "2" : n.startsWith("t") ? "3" : n} `)
        .replace(/\b(?:(?:en|y) )?(?:el|del|los) (?=(?:capitulo|versiculos?|verso)\b)/g, "")
        .replace(/\b(versiculos?) del\b/g, "$1")
}

const ES_CUE_PATTERNS: RegExp[] = [/\bvamos\s+a\b/, /\babr(?:an|amos|e)\s+(?:(?:sus|la|tu)\s+biblias?\s+)?en\b/, /\b(?:leamos|busquen)\b/]

const EN_ONES: Record<string, number> = {
    zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5,
    six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
    eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
    sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19
}

const EN_TENS: Record<string, number> = {
    twenty: 20, thirty: 30, forty: 40, fifty: 50,
    sixty: 60, seventy: 70, eighty: 80, ninety: 90
}

const TL_UNITS: Record<string, number> = {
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
    labingisa: 11, labingdalawa: 12, labindalawa: 12, labintatlo: 13, labingtatlo: 13, labingapat: 14,
    labinlima: 15, labinglima: 15, labinganim: 16, labinpito: 17, labingpito: 17, labingwalo: 18, labinsiyam: 19, labingsiyam: 19,
    dalawampu: 20, tatlumpu: 30, apatnapu: 40, limampu: 50,
    animnapu: 60, pitumpu: 70, walumpu: 80
}

// Filipino spellings of Spanish-loan numbers (used only when Tagalog is enabled)
const TL_LOAN_UNITS: Record<string, number> = {
    uno: 1,
    dos: 2,
    tres: 3,
    kwatro: 4, kuwatro: 4,
    singko: 5, sinko: 5,
    sais: 6, says: 6,
    syete: 7, siyete: 7,
    otso: 8,
    nwebe: 9, nuwebe: 9,
    diyes: 10, dyes: 10, dies: 10,
    onse: 11,
    dose: 12,
    trese: 13,
    katorse: 14,
    kinse: 15,
    disisais: 16, disisays: 16, disiseis: 16, desisais: 16,
    disisyete: 17, disisiyete: 17, desisyete: 17,
    disiotso: 18, disyotso: 18, disiotsyo: 18, desiotso: 18,
    disinwebe: 19, disinuwebe: 19, desinwebe: 19,
    bente: 20, beinte: 20, beynte: 20,
    trenta: 30, treinta: 30,
    kwarenta: 40, kuwarenta: 40,
    singkwenta: 50, sinkwenta: 50,
    sisenta: 60, sesenta: 60,
    sitenta: 70, setenta: 70,
    otsenta: 80, otsyenta: 80,
    nobenta: 90, nuwenta: 90
}

const TL_ORDINAL_STEMS: Record<string, number> = {
    una: 1, unang: 1,
    lawa: 2, ikalawa: 2, ikalawang: 2, pangalawa: 2, pangalawang: 2,
    tlo: 3, ikatlo: 3, ikatlong: 3, pangatlo: 3, pangatlong: 3,
    apat: 4, lima: 5, anim: 6, pito: 7, walo: 8, siyam: 9, sampu: 10
}

const CHAPTER_WORDS = new Set(["chapter", "chap", "ch", "kabanata", "kabanatang", "kapitulo", "kapitulong", "tsapter"])
const VERSE_WORDS = new Set(["verse", "verses", "v", "vv", "vs", "talata", "talatang", "bersikulo", "bersikulong", "berso", "bersong"])
const RANGE_WORDS = new Set(["to", "through", "thru", "hanggang", "until"])
const FILLER_WORDS = new Set(["uh", "um", "er", "ah", "eh", "hmm", "mm", "na", "po"])
const TL_LINKERS = new Set(["ang", "ay", "sa", "ng", "na"])
const NON_REF_AFTER_NUMBER = new Set(["am", "pm", "oclock", "pesos", "peso", "piso", "php", "dollars", "dollar", "cents"])
const NON_REF_BARE_AFTER = new Set(["taon", "taong", "year", "years", "buwan", "araw", "anak", "bata", "tao"])
const TL_TIME_OF_DAY = new Set(["umaga", "hapon", "gabi", "tanghali", "madaling"])

function isNonRefTrailing(tokens: string[], pos: number, allowBareUnits: boolean): boolean {
    if (pos >= tokens.length) return false
    const tok = tokens[pos]
    if (NON_REF_AFTER_NUMBER.has(tok)) return true
    if (allowBareUnits && NON_REF_BARE_AFTER.has(tok)) return true
    if (tok === "ng" && pos + 1 < tokens.length && TL_TIME_OF_DAY.has(tokens[pos + 1])) return true
    return false
}

function skipFillers(tokens: string[], pos: number, includeTlLinkers: boolean): number {
    while (pos < tokens.length && (FILLER_WORDS.has(tokens[pos]) || (includeTlLinkers && TL_LINKERS.has(tokens[pos])))) pos += 1
    return pos
}

export function hasCuePhrase(text: string, language: ListenLanguage = "both"): boolean {
    if (isSpanish(language) && ES_CUE_PATTERNS.some((re) => re.test(text.toLowerCase()))) return true
    return CUE_PATTERNS.some((re) => re.test(text))
}

export function normalizeTranscript(raw: unknown): string {
    return String(raw || "")
        .toLowerCase()
        .replace(/[“”"'`.,!?();]+/g, " ")
        .replace(/\b(\d+)\s*:\s*(\d+)\s*[-–—]\s*(\d+)\b/g, " $1:$2-$3 ")
        .replace(/\b(\d+)\s*:\s*(\d+)(?!\s*[-–—\d])\b/g, " $1:$2 ")
        .replace(/(?<!:\s*\d*)\b(\d+)\s*[-–—]\s*(\d+)\b/g, " $1-$2 ")
        .replace(/(?<!\d)[-–—]|[-–—](?!\d)/g, " ")
        .replace(/\b(ikalabing|ikalabin|labing|labin)\s+(isa|dalawa|tatlo|apat|lima|anim|pito|walo|siyam)\b/g, "$1$2")
        .replace(/\b(ika)\s+(isang?|dalawang?|tatlong?|apat|limang?|anim|pitong?|walong?|siyam|sampung?|labing\w+|labin\w+|dalawampu|tatlumpu|apatnapu|limampu|\d{1,3})\b/g, "$1$2")
        .replace(/\b(pang|pan|pam)\s+(apat|lima|anim|pito|walo|siyam|sampu)\b/g, "$1$2")
        .replace(/\b(bente|beinte|beynte|trenta|treinta|kwarenta|kuwarenta|singkwenta|sinkwenta)(uno|dos|tres|kwatro|kuwatro|singko|sinko|sais|says|syete|siyete|otso|nwebe|nuwebe)\b/g, "$1 $2")
        .replace(/\b(dalawampu|tatlumpu|apatnapu|limampu|animnapu|pitumpu|walumpu|siyamnapu)\s*(?:at|t)\s+/g, "$1 ")
        .replace(/\b(apat|anim|siyam)\s+na\b/g, "$1")
        .replace(/\s+/g, " ")
        .trim()
}

function parseTagalogOrdinal(tok: string): number | null {
    if (tok in TL_ORDINAL_STEMS) return TL_ORDINAL_STEMS[tok]
    const stripped = tok.endsWith("ng") && tok.length > 3 ? tok.slice(0, -2) : tok.endsWith("g") && tok.length > 3 ? tok.slice(0, -1) : tok
    if (tok.startsWith("ika")) {
        const rest = stripped.slice(3)
        if (/^\d{1,3}$/.test(rest)) return Number.parseInt(rest, 10)
        if (rest in TL_UNITS) return TL_UNITS[rest]
        if (rest in TL_ORDINAL_STEMS) return TL_ORDINAL_STEMS[rest]
        const rawRest = tok.slice(3)
        if (rawRest in TL_UNITS) return TL_UNITS[rawRest]
    }
    const pangMatch = stripped.match(/^(?:pang|pan|pam)(.+)$/)
    if (pangMatch) {
        const rest = pangMatch[1]
        if (rest in TL_UNITS) return TL_UNITS[rest]
    }
    return null
}

function normalizeOrdinals(tokens: string[], allowTl = false): string[] {
    const out: string[] = []
    for (let i = 0; i < tokens.length; i += 1) {
        const tok = tokens[i]
        if (ORDINAL_MAP.has(tok) && i + 1 < tokens.length) out.push(ORDINAL_MAP.get(tok)!)
        else if (allowTl) {
            const ord = parseTagalogOrdinal(tok)
            out.push(ord !== null ? String(ord) : tok)
        } else out.push(tok)
    }
    return out
}

export function parseNumberAt(tokens: string[], idx: number, lang: ListenLanguage = "both"): { value: number; length: number } | null {
    if (idx >= tokens.length) return null
    const tok = tokens[idx]

    if (/^\d{1,3}$/.test(tok)) return { value: Number.parseInt(tok, 10), length: 1 }

    const allowEn = lang === "en" || lang === "both" || lang === "en-es"
    const allowTl = lang === "tl" || lang === "both" || lang === "en-es" // en-es is the default: keeps Tagalog

    if (allowEn) {
        if (tok === "hundred") return { value: 100, length: 1 }
        if (tok in EN_ONES) {
            const base = EN_ONES[tok]
            if (base >= 1 && base <= 9 && tokens[idx + 1] === "hundred") {
                let total = base * 100
                let len = 2
                if (tokens[idx + len] === "and") len += 1
                const tail = parseNumberAt(tokens, idx + len, "en")
                if (tail && tail.value > 0 && tail.value < 100) {
                    total += tail.value
                    len += tail.length
                }
                return { value: total, length: len }
            }
            return { value: base, length: 1 }
        }
        if (tok in EN_TENS) {
            const tens = EN_TENS[tok]
            const next = tokens[idx + 1]
            if (next && next in EN_ONES && EN_ONES[next] >= 1 && EN_ONES[next] <= 9) {
                return { value: tens + EN_ONES[next], length: 2 }
            }
            return { value: tens, length: 1 }
        }
    }

    if (allowTl) {
        if (tok === "daan" || tok === "daang") {
            let total = 100
            let len = 1
            if (tokens[idx + len] === "at") len += 1
            const tail = parseNumberAt(tokens, idx + len, "tl")
            if (tail && tail.value > 0 && tail.value < 100) {
                total += tail.value
                len += tail.length
            }
            return { value: total, length: len }
        }
        const tlVal = TL_UNITS[tok] ?? TL_LOAN_UNITS[tok]
        if (tlVal !== undefined) {
            if (tlVal >= 1 && tlVal <= 9 && (tokens[idx + 1] === "daan" || tokens[idx + 1] === "daang")) {
                let total = tlVal * 100
                let len = 2
                if (tokens[idx + len] === "at") len += 1
                const tail = parseNumberAt(tokens, idx + len, "tl")
                if (tail && tail.value > 0 && tail.value < 100) {
                    total += tail.value
                    len += tail.length
                }
                return { value: total, length: len }
            }
            if (tlVal >= 20 && tlVal <= 90 && tlVal % 10 === 0) {
                const next = tokens[idx + 1]
                const nextVal = next ? (TL_UNITS[next] ?? TL_LOAN_UNITS[next]) : undefined
                if (nextVal !== undefined && nextVal >= 1 && nextVal <= 9) {
                    return { value: tlVal + nextVal, length: 2 }
                }
                if (next === "y") {
                    const yTok = tokens[idx + 2]
                    const yVal = yTok ? (TL_UNITS[yTok] ?? TL_LOAN_UNITS[yTok]) : undefined
                    if (yVal !== undefined && yVal >= 1 && yVal <= 9) {
                        return { value: tlVal + yVal, length: 3 }
                    }
                }
            }
            return { value: tlVal, length: 1 }
        }
    }

    return isSpanish(lang) ? parseSpanishNumberAt(tokens, idx) : null
}

function parseSpanishNumberAt(tokens: string[], idx: number): { value: number; length: number } | null {
    const tok = tokens[idx]
    const hundred = ES_HUNDREDS.get(tok)
    if (hundred !== undefined) {
        const tail = idx + 1 < tokens.length ? parseSpanishNumberAt(tokens, idx + 1) : null
        return tail && tail.value < 100 ? { value: hundred + tail.value, length: 1 + tail.length } : { value: hundred, length: 1 }
    }
    const tens = ES_TENS.get(tok)
    if (tens !== undefined) {
        const unit = tokens[idx + 1] === "y" ? ES_SMALL.get(tokens[idx + 2]) : undefined
        return unit !== undefined && unit < 10 ? { value: tens + unit, length: 3 } : { value: tens, length: 1 }
    }
    const small = ES_SMALL.get(tok)
    return small === undefined ? null : { value: small, length: 1 }
}

export function buildRefKey(ref: { bookIndex: number; chapter: number; startVerse: number; endVerse: number | null }): string {
    return `${ref.bookIndex}:${ref.chapter}:${ref.startVerse}:${ref.endVerse === null ? "all" : ref.endVerse}`
}

// Maximum realistic chapters per canonical Protestant book (for range sanity when no Bible object is loaded)
const MAX_CHAPTERS = [
    50, 40, 27, 36, 34, 24, 21, 4, 31, 24, 22, 25, 29, 36, 10, 13, 10, 42, 150, 31, 12, 8, 66, 52, 5, 48, 12, 14, 3, 9,
    1, 4, 7, 3, 3, 3, 2, 14, 4, 28, 16, 24, 21, 28, 16, 16, 13, 6, 6, 4, 4, 5, 3, 6, 4, 3, 1, 13, 5, 5, 3, 5, 1, 1, 1, 22
]

function isValidRef(
    ref: { bookIndex: number; chapter: number; startVerse: number; endVerse: number | null },
    validator?: (ref: { bookIndex: number; chapter: number; startVerse: number; endVerse: number | null }) => boolean
): boolean {
    if (ref.bookIndex < 0 || ref.bookIndex >= BOOKS.length) return false
    if (!Number.isInteger(ref.chapter) || ref.chapter < 1 || ref.chapter > MAX_CHAPTERS[ref.bookIndex]) return false
    if (!Number.isInteger(ref.startVerse) || ref.startVerse < 1 || ref.startVerse > 176) return false
    if (ref.endVerse !== null && (!Number.isInteger(ref.endVerse) || ref.endVerse < ref.startVerse || ref.endVerse > 176)) return false
    if (validator) return validator(ref)
    return true
}

function buildCandidate(
    ref: { bookIndex: number; chapter: number; startVerse: number; endVerse: number | null },
    confidence: number,
    sourceText: string
): DetectedReference {
    const book = BOOKS[ref.bookIndex].name
    const full = { book, bookIndex: ref.bookIndex, chapter: ref.chapter, startVerse: ref.startVerse, endVerse: ref.endVerse }
    return {
        ...full,
        reference: formatReference(full),
        key: buildRefKey(full),
        confidence: Math.round(Math.min(1, Math.max(0, confidence)) * 100) / 100,
        sourceText
    }
}

export function detectReferences(
    transcript: string,
    options: {
        threshold?: number
        language?: ListenLanguage
        validator?: (ref: { bookIndex: number; chapter: number; startVerse: number; endVerse: number | null }) => boolean
    } = {}
): DetectResult {
    const raw = String(transcript || "").trim()
    const threshold = options.threshold ?? DEFAULT_THRESHOLD
    const language = options.language ?? "both"
    if (!raw) return { detected: false, transcript: raw, candidates: [], top: null }

    const spanish = isSpanish(language)
    const text = spanish ? stripAccents(raw) : raw
    const cue = hasCuePhrase(text, language)
    const norm = applyNumbered(spanish ? normalizeSpanish(normalizeTranscript(text)) : normalizeTranscript(text))
    const phrases = getActivePhrases(spanish)
    const isRange = (token: string) => RANGE_WORDS.has(token) || (spanish && ES_RANGE_WORDS.has(token))
    if (!norm) return { detected: false, transcript: raw, candidates: [], top: null }

    const allowTl = language === "tl" || language === "both" || language === "en-es"
    const tokens = normalizeOrdinals(norm.split(" ").filter(Boolean), allowTl)
    const candidates: DetectedReference[] = []
    const seenKeys = new Set<string>()

    for (let i = 0; i < tokens.length; i += 1) {
        let matchedBook: { bookIndex: number; length: number; phrase: string } | null = null
        for (const bp of phrases) {
            const bpTokens = bp.phrase.split(" ")
            if (i + bpTokens.length > tokens.length) continue
            let ok = true
            for (let j = 0; j < bpTokens.length; j += 1) {
                if (tokens[i + j] !== bpTokens[j]) {
                    ok = false
                    break
                }
            }
            if (ok) {
                matchedBook = { bookIndex: bp.bookIndex, length: bpTokens.length, phrase: bp.phrase }
                break
            }
        }
        if (!matchedBook) continue

        let pos = i + matchedBook.length
        if (pos >= tokens.length) continue

        // Case 0 (Tagalog pre-book chapter): "sa ikatlong kabanata ng Juan, talata 16" / "kabanata 3 ng Juan talata 16"
        let preChapter: number | null = null
        if (allowTl && i >= 2 && tokens[i - 1] === "ng") {
            let back = i - 2
            if (CHAPTER_WORDS.has(tokens[back]) && back >= 1) {
                const chTok = parseNumberAt(tokens, back - 1, language)
                if (chTok && chTok.length === 1 && chTok.value >= 1) preChapter = chTok.value
            } else {
                const chTok = parseNumberAt(tokens, back, language)
                if (chTok && chTok.length === 1 && chTok.value >= 1 && back >= 1 && CHAPTER_WORDS.has(tokens[back - 1])) {
                    preChapter = chTok.value
                }
            }
        }

        // Case 1: compact "3:16" or "3:16-18"
        const colonMatch = preChapter === null ? tokens[pos].match(/^(\d{1,3}):(\d{1,3})(?:-(\d{1,3}))?$/) : null
        if (colonMatch) {
            const chapter = Number.parseInt(colonMatch[1], 10)
            const startVerse = Number.parseInt(colonMatch[2], 10)
            let endVerse = colonMatch[3] ? Number.parseInt(colonMatch[3], 10) : startVerse
            const confidence = cue ? 0.96 : 0.88
            if (pos + 1 < tokens.length && isRange(tokens[pos + 1])) {
                const endTok = parseNumberAt(tokens, pos + 2, language)
                if (endTok && endTok.value >= startVerse) {
                    endVerse = endTok.value
                    pos += 1 + endTok.length
                }
            }
            const ref = { bookIndex: matchedBook.bookIndex, chapter, startVerse, endVerse }
            if ((!allowTl || !isNonRefTrailing(tokens, pos + 1, false)) && isValidRef(ref, options.validator) && !seenKeys.has(buildRefKey(ref))) {
                seenKeys.add(buildRefKey(ref))
                candidates.push(buildCandidate(ref, confidence, raw))
            }
            i = pos
            continue
        }

        // Case 2: optional chapter word (skip 1 speech filler like "uh"/"um")
        const refStartIdx = pos
        let hadChapterWord = preChapter !== null
        let chapter: number
        if (preChapter !== null) {
            chapter = preChapter
        } else {
            if (pos < tokens.length && FILLER_WORDS.has(tokens[pos])) pos += 1
            if (pos < tokens.length && (CHAPTER_WORDS.has(tokens[pos]) || (spanish && tokens[pos] === "capitulo"))) {
                hadChapterWord = true
                pos += 1
                if (pos < tokens.length && FILLER_WORDS.has(tokens[pos])) pos += 1
            }

            const chParsed = parseNumberAt(tokens, pos, language)
            if (!chParsed || chParsed.value < 1) continue
            chapter = chParsed.value
            pos += chParsed.length

            // Tagalog post-position chapter marker: "Juan ikatlong kabanata ..." / "Juan ikaapat na kabanata ..."
            if (allowTl) {
                const afterCh = skipFillers(tokens, pos, true)
                if (afterCh < tokens.length && CHAPTER_WORDS.has(tokens[afterCh])) {
                    hadChapterWord = true
                    pos = afterCh + 1
                }
            }
        }

        // Skip speech fillers between chapter and verse; only skip Tagalog linkers when a verse word follows
        // e.g. "Mark 11 uh 23", "sa Juan 3 ang talata ay 16", "Juan 3 sa talatang 16"
        pos = skipFillers(tokens, pos, false)
        if (allowTl) {
            const afterLinkers = skipFillers(tokens, pos, true)
            if (afterLinkers < tokens.length && (VERSE_WORDS.has(tokens[afterLinkers]) || (spanish && /^(versiculos?|verso)$/.test(tokens[afterLinkers])))) {
                pos = afterLinkers
            }
        }

        let hadVerseWord = false
        if (pos < tokens.length && (VERSE_WORDS.has(tokens[pos]) || (spanish && /^(versiculos?|verso)$/.test(tokens[pos])))) {
            hadVerseWord = true
            pos += 1
            pos = skipFillers(tokens, pos, allowTl)
        }

        let startVerse = 1
        let endVerse: number | null = null
        if (pos < tokens.length) {
            const rangeDash = tokens[pos].match(/^(\d{1,3})-(\d{1,3})$/)
            if (rangeDash && (hadVerseWord || hadChapterWord)) {
                startVerse = Number.parseInt(rangeDash[1], 10)
                endVerse = Number.parseInt(rangeDash[2], 10)
                pos += 1
            } else {
                const vParsed = parseNumberAt(tokens, pos, language)
                if (vParsed && vParsed.value >= 1) {
                    startVerse = vParsed.value
                    endVerse = startVerse
                    pos += vParsed.length
                    // Tagalog post-position verse marker: "... ikalabing anim na talata"
                    if (allowTl) {
                        const afterVerse = skipFillers(tokens, pos, true)
                        if (afterVerse < tokens.length && VERSE_WORDS.has(tokens[afterVerse])) {
                            hadVerseWord = true
                            pos = afterVerse + 1
                        }
                    }
                    if (pos < tokens.length && isRange(tokens[pos])) {
                        const vEnd = parseNumberAt(tokens, pos + 1, language)
                        if (vEnd && vEnd.value >= startVerse) {
                            endVerse = vEnd.value
                            pos += 1 + vEnd.length
                        }
                    }
                }
            }
        }

        if (allowTl && isNonRefTrailing(tokens, pos, !hadChapterWord && !hadVerseWord)) continue

        let confidence = 0.45
        if (hadChapterWord && hadVerseWord) confidence = 0.92
        else if (hadChapterWord && endVerse !== null) confidence = 0.85
        else if (hadChapterWord) confidence = 0.78
        else if (hadVerseWord && endVerse !== null) confidence = 0.84
        else if (endVerse !== null) confidence = 0.72
        else if (cue) confidence = 0.72

        if (cue) confidence += 0.08
        if (matchedBook.phrase === "awit" || matchedBook.phrase === "roma" || matchedBook.phrase === "juan") {
            confidence = Math.min(1, confidence + 0.02)
        }
        // Bare-number Tagalog-mode references without any chapter/verse word must stay uncertain (< 0.8) even with a cue phrase.
        const isBare = !hadChapterWord && !hadVerseWord && endVerse !== null
        if (allowTl && isBare) {
            confidence = Math.min(confidence, 0.74)
        }
        const bareTagalogLoan = isBare && language !== "es" && tokens.slice(refStartIdx, pos).some((tok) => tok in TL_LOAN_UNITS)

        const ref = { bookIndex: matchedBook.bookIndex, chapter, startVerse, endVerse }
        if (!isValidRef(ref, options.validator)) continue

        const key = buildRefKey(ref)
        if (seenKeys.has(key)) continue
        seenKeys.add(key)

        const cand = buildCandidate(ref, confidence, raw)
        if (bareTagalogLoan) cand.bareTagalogLoan = true
        candidates.push(cand)
        i = pos - 1
    }

    candidates.sort((a, b) => b.confidence - a.confidence)
    const passing = candidates.filter((c) => c.confidence >= threshold)
    if (passing.length === 0) return { detected: false, transcript: raw, candidates: [], top: null }

    const top = passing[0]
    top.alternatives = passing.slice(1).filter((c) => c.key !== top.key).slice(0, 3)
    return { detected: true, transcript: raw, candidates: [top, ...top.alternatives], top }
}

export interface ProgressiveBibleHint {
    book: string
    bookIndex: number
    chapter: number | null
    verse: number | null
    label: string
}

// ADDENDUM 6 ("book muna lagi"): as soon as a Bible book name is heard, surface book -> chapter -> verse
// for operator preview/suggestion only. Never triggers live output by itself.
export function detectProgressiveHint(transcript: string, language: ListenLanguage = "both"): ProgressiveBibleHint | null {
    const raw = String(transcript || "").trim()
    if (!raw) return null
    const spanish = isSpanish(language)
    const text = spanish ? stripAccents(raw) : raw
    const norm = applyNumbered(spanish ? normalizeSpanish(normalizeTranscript(text)) : normalizeTranscript(text))
    if (!norm) return null
    const phrases = getActivePhrases(spanish)
    const allowTl = language === "tl" || language === "both" || language === "en-es"
    const tokens = normalizeOrdinals(norm.split(" ").filter(Boolean), allowTl)

    // Scan from the end so the most recently spoken book wins
    let last: ProgressiveBibleHint | null = null
    for (let i = 0; i < tokens.length; i += 1) {
        let matched: { bookIndex: number; length: number; phrase: string } | null = null
        for (const bp of phrases) {
            const bpTokens = bp.phrase.split(" ")
            if (i + bpTokens.length > tokens.length) continue
            let ok = true
            for (let j = 0; j < bpTokens.length; j += 1) {
                if (tokens[i + j] !== bpTokens[j]) {
                    ok = false
                    break
                }
            }
            if (ok) {
                matched = { bookIndex: bp.bookIndex, length: bpTokens.length, phrase: bp.phrase }
                break
            }
        }
        if (!matched) continue
        // Avoid false book hints on common English words like "romance" or "mark" or "job" or "song" unless followed by a number/chapter cue or canonical multi-letter book
        const ambiguousBare = new Set(["romance", "mark", "job", "song", "acts", "judges", "numbers", "kings", "john", "luke", "ruth", "james", "peter", "jude"])
        let pos = i + matched.length
        let chapter: number | null = null
        let verse: number | null = null

        if (pos < tokens.length) {
            const colon = tokens[pos].match(/^(\d{1,3}):(\d{1,3})/)
            if (colon) {
                chapter = Number.parseInt(colon[1], 10)
                verse = Number.parseInt(colon[2], 10)
            } else {
                let p = pos
                if (p < tokens.length && FILLER_WORDS.has(tokens[p])) p += 1
                if (p < tokens.length && (CHAPTER_WORDS.has(tokens[p]) || (spanish && tokens[p] === "capitulo"))) {
                    p += 1
                    if (p < tokens.length && FILLER_WORDS.has(tokens[p])) p += 1
                }
                const ch = parseNumberAt(tokens, p, language)
                if (ch && ch.value >= 1 && ch.value <= MAX_CHAPTERS[matched.bookIndex]) {
                    chapter = ch.value
                    p += ch.length
                    if (p < tokens.length && FILLER_WORDS.has(tokens[p])) p += 1
                    if (p < tokens.length && (VERSE_WORDS.has(tokens[p]) || (spanish && /^(versiculos?|verso)$/.test(tokens[p])))) {
                        p += 1
                        if (p < tokens.length && FILLER_WORDS.has(tokens[p])) p += 1
                    }
                    const vs = parseNumberAt(tokens, p, language)
                    if (vs && vs.value >= 1 && vs.value <= 176) verse = vs.value
                }
            }
        }

        if (chapter === null && ambiguousBare.has(matched.phrase) && !hasCuePhrase(text, language)) continue
        const book = BOOKS[matched.bookIndex].name
        const label = chapter === null ? book : verse === null ? `${book} ${chapter}` : `${book} ${chapter}:${verse}`
        last = { book, bookIndex: matched.bookIndex, chapter, verse, label }
    }
    return last
}
