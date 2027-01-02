// Voice control brain: pure code, no stores, no DOM, no network. Fed with the words the speech engine commits.
// Rule: unsure means `suggest`, never a wrong verse on the screen.
import type { DetectFn } from "./autopilotCore"
import { applyNumbered, BOOKS, formatReference, parseNumberAt } from "./listenDetector"
import type { SemanticIndex } from "./semanticMatch"
import { BATCH, runNow } from "./slices"

export interface QuoteVerse {
    book: number // 1-66
    chapter: number
    verse: number
    text: string
}

export interface CustomVoicePhrases {
    nextVerse?: string
    prevVerse?: string
    nextSlide?: string
    prevSlide?: string
}

export type VoiceHit = { kind: "verse"; reference: string; key: string; confidence: number; suggest: boolean; hold: number /* ms to wait for the rest of the number, 0 = show now */; quoted?: boolean } | { kind: "step"; dir: 1 | -1; suggest: boolean } | { kind: "slide_step"; dir: 1 | -1; suggest: boolean } | { kind: "version"; want: string; suggest: boolean }

const DEDUPE_MS = 60_000
const NEW_LINE_MS = 3000 // this long with no words: what came before is another sentence
const PAUSE_MS = 700 // a command must start after at least this much quiet to count as said on its own
const GRAM = 4
const SHOW_RUN = 7 // words in a row, in one verse only, before quoted text goes on screen by itself
const SUGGEST_RUN = 5
const PARALLEL_RUN = 8 // shared with a verse elsewhere: a synoptic or repeated passage
const LEAD = 3 // the next best verse must be this many words behind

export const words = (text: string) =>
    String(text || "")
        .toLowerCase()
        .replace(/[’']/g, "")
        .match(/[\p{L}\p{N}]+/gu) || []

// longest run of consecutive words shared with a verse; verses of all installed translations are merged by reference
export const createQuoteIndex = (verses: QuoteVerse[]) => runNow(buildQuoteIndex(verses))

export function* buildQuoteIndex(verses: QuoteVerse[]) {
    const tokens: ReturnType<typeof words>[] = []
    const grams = new Map<string, number[]>() // gram -> flat [verse, position, verse, position, ...]
    const byRef = new Map<string, number[]>() // "book.chapter.verse" -> that verse in every translation
    for (let v = 0; v < verses.length; v++) {
        if (v % BATCH === 0) yield
        const t = words(verses[v].text)
        tokens.push(t)
        const ref = `${verses[v].book}.${verses[v].chapter}.${verses[v].verse}`
        byRef.set(ref, [...(byRef.get(ref) || []), v])
        for (let i = 0; i + GRAM <= t.length; i++) {
            const g = t.slice(i, i + GRAM).join(" ")
            const list = grams.get(g)
            if (list) list.push(v, i)
            else grams.set(g, [v, i])
        }
    }

    // early words can point at one passage while the speaker is reading its twin, so judge the whole verse
    const hasParallel = (v: number) => {
        const own = tokens[v]
        for (let i = 0; i + PARALLEL_RUN <= own.length; i++) {
            const list = grams.get(own.slice(i, i + GRAM).join(" ")) || []
            for (let k = 0; k < list.length; k += 2) {
                const other = verses[list[k]]
                if (other.book === verses[v].book && other.chapter === verses[v].chapter) continue
                let run = GRAM
                while (run < PARALLEL_RUN && own[i + run] === tokens[list[k]][list[k + 1] + run]) run++
                if (run === PARALLEL_RUN) return true
            }
        }
        return false
    }

    const textsOf = (book: number, chapter: number, verse: number) => (byRef.get(`${book}.${chapter}.${verse}`) || []).map((v) => tokens[v])

    const search = (said: string[]): { verse: QuoteVerse; run: number; lead: number; parallel: boolean } | null => {
        const best = new Map<string, { verse: QuoteVerse; run: number; index: number }>()
        for (let q = 0; q + GRAM <= said.length; q++) {
            const list = grams.get(said.slice(q, q + GRAM).join(" "))
            if (!list) continue
            for (let k = 0; k < list.length; k += 2) {
                const t = tokens[list[k]]
                let run = GRAM
                while (q + run < said.length && said[q + run] === t[list[k + 1] + run]) run++
                const verse = verses[list[k]]
                const key = `${verse.book}.${verse.chapter}.${verse.verse}`
                if (run > (best.get(key)?.run || 0)) best.set(key, { verse, run, index: list[k] })
            }
        }
        const [first, second] = [...best.values()].sort((a, b) => b.run - a.run)
        return first ? { verse: first.verse, run: first.run, lead: first.run - (second?.run || 0), parallel: first.run >= SHOW_RUN && hasParallel(first.index) } : null
    }
    return Object.assign(search, { textsOf })
}

// what a preacher puts between a reference and reading it
const READING_LEAD = /^(says|said|reads|ang|sabi|sinasabi|ay|ganito|po|amen)$/
const READ_RUN = 4 // fewer is enough only from the verse's first word: "in the world" is in many sentences

// words said after a reference: are they that verse being read? "maybe" = its opening words, too few to tell yet
function reading(after: string[], texts: string[][]): "yes" | "maybe" | "no" {
    let from = 0
    while (from < after.length && READING_LEAD.test(after[from])) from++
    const said = after.slice(from)
    if (!said.length) return "maybe"
    let opening = false
    for (const verse of texts) {
        for (let start = 0; start < verse.length; start++) {
            let run = 0
            while (run < said.length && said[run] === verse[start + run]) run++
            if (run >= READ_RUN || (start === 0 && run >= READ_RUN - 1)) return "yes"
            if (start === 0 && run === said.length) opening = true
        }
    }
    return opening ? "maybe" : "no"
}

const NUMBERISH = /^(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|[a-z]+teen|[a-z]+ty|hundred|and|to|through|verse|verses|chapter|isa|dalawa|tatlo|apat|lima|anim|pito|walo|siyam|sampu|at|talata|kabanata|hanggang|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|dieci[a-zé]+|veinti[a-zóé]+|veinte|treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa|cien|ciento|y|al|hasta|vers[ií]culos?|cap[ií]tulo)$/
// "verse twenty" may still become "twenty eight": such an ending has to wait
const OPEN_END = /^(20|30|40|50|60|70|80|90|100|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|and|to|through|dalawampu|tatlumpu|apatnapu|limampu|hanggang|at|bente|beinte|beynte|trenta|kwarenta|kuwarenta|singkwenta|sinkwenta|veinte|treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa|ciento|y|al|hasta)$/

// "ver": the engine commits the first half of "verse" about 0.3 s before the rest
// "seven" arrives a moment before "teen"
const CAN_GROW = /^(four|six|seven|eight|nine)$/
const NUMBERED_JOHN = /\b(one|two|three) (?=(john|juan)\b)/g
// "thirteen one thirteen" is how "thirteen verse thirteen" can come out
const VERSE_WORD = /\b(verses?|ver|talata|bersikulo|vers[ií]culos?|cap[ií]tulo)(?![\p{L}])/u
// a teen is often a misheard "twenty ...", whose unit lands a moment later
const TEEN = /^(ten|eleven|twelve|(thir|four|fif|six|seven|eigh|nine)teen)$/
const UNIT = "one|two|three|four|five|six|seven|eight|nine"
const BELOW_TWENTY = `${UNIT}|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen`
const TENS = "twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety"
// "verse twelve twenty six": one of the numbers is wrong. Not for "verses six seven", which announces a list.
const TWO_NUMBERS = new RegExp(`\\b(?:verse|ver se|ver|talata)\\s+(?:(?:${TENS})\\s+)?(?:${BELOW_TWENTY})\\s+(?:${BELOW_TWENTY}|${TENS})\\b`)
// "verse one verse twelve": the speaker corrected themselves, or a word was misheard
const TWO_VERSES = /\b(verse|ver se)\b.*\b(verse|ver se)\b/
// books whose name is also an everyday word: without "chapter" or "verse" they must be said on their own
const EVERYDAY = /^(Job|Mark|Acts|Numbers|Judges|Song of Solomon|John) /
const REF_WORD = /\b(chapter|kabanata|kabanatang|kapitulo|kapitulong|tsapter|verses?|ver|talata|talatang|bersikulo|bersikulong|berso|bersong)\b/
// books that are also people's names: "call john 9 11" is not a reference
const PERSON = /^(Matthew|Mark|Luke|John|Ruth|James|Peter|Jude|Daniel|Joshua|Samuel|Timothy|Titus|Joel|Amos|Jonah|Micah|Esther|Ezra|Nehemiah|Isaiah|Jeremiah|Job) /
// "the bible says john 3 16" leads into a reference just as "turn to" does
const SCRIPTURE_SAYS = /\b((the )?(bible|scripture) (says|said)( in)?|sabi (sa|ng) (bibliya|biblia)) /g
const LEAD_IN = /^((ok|okay|and|so|now|amen|please|po|next|lets|let|us|turn|go|open|read|with|me|your|bibles?|to|in|sa|ang|basahin|natin|buksan|vamos a|abran sus biblias en|leamos en|leamos) ?)*$/

const STEP = /(next|susunod|sunod|previous|naunang|nakaraang|nakaraan)( na)? (ver|verse|talata|bersikulo)$/
const SLIDE_STEP = /(next|susunod|sunod|previous|naunang|nakaraang|nakaraan)( na)? slides?$/
const VERSE_IN_CHAPTER = /(?:^| )(?:(?:go to|turn to|jump to|balik(?: muna)? sa|read|sa|to) )?(?:verse|talata|bersikulo) (\d{1,3})$/
const ACTIVE_CHAPTER_TTL_MS = 5 * 60_000
const VERSIONS = "kjv|king james|tagalog|filipino|english|ingles|adb|adb1905|ang dating biblia|bsb|berean|rv1909|reina valera|rvr|niv|nlt|esv|nkjv|nasb|amp|msg|message|web|world english|asv|csb|hcsb|mbb|mbbtag|magandang balita|(?:ta|to|da) ?g[ao]l[ao][gk]?"
const VERSION = new RegExp(`(?:^| )(?:(?:can|could) (?:i|we) (?:get|have|see)|give me|read (?:it|that) in|basahin (?:natin|po natin) sa|sa|in)(?: the| ang)? (${VERSIONS})(?: version| translation| please| po)*$`)
const FILLER = /^(ok|okay|and|so|alright|now|please|po|ang|yung|then|amen|next|sige)$/
const NAMED: Record<string, string> = { "king james": "kjv", filipino: "tagalog", adb: "tagalog", adb1905: "tagalog", "ang dating biblia": "tagalog", ingles: "english", berean: "bsb", "reina valera": "rv1909", rvr: "rv1909", "world english": "web", message: "msg", mbb: "mbbtag", "magandang balita": "mbbtag" }

function matchCustomPhrase(text: string, rawList?: string): string | null {
    if (!rawList) return null
    for (const part of rawList.split(",")) {
        const norm = words(part).join(" ")
        if (!norm) continue
        if (!norm.includes(" ") && norm.length < 5) continue
        if (text === norm || text.endsWith(` ${norm}`)) return norm
    }
    return null
}

export function createVoice(options: { detect: DetectFn; quotes?: ReturnType<typeof createQuoteIndex> | null; semantic?: SemanticIndex | null; customPhrases?: CustomVoicePhrases | null }) {
    let quotes = options.quotes || null
    let semantic = options.semantic || null
    let customPhrases: CustomVoicePhrases | null = options.customPhrases || null
    let line: string[] = [] // words not yet acted on
    let lastAt = -Infinity
    let saidSinceAct = 0
    let sincePause = 0 // words since the last real pause
    let heardNumberedJohn = false
    let peekedAt = 0 // when a command was acted on from a partial result; its committed words follow shortly
    let spokenRefAt = -Infinity
    let activeChapter: { book: string; bookIndex: number; chapter: number; at: number } | null = null
    const shown = new Map<string, number>()
    const offered = new Set<string>() // quotes already put on the chip

    function recordActiveChapter(ref: string, key: string, at: number) {
        const parts = key.split(":")
        const bookIndex = Number(parts[0])
        const chapter = Number(parts[1])
        if (!Number.isFinite(bookIndex) || !Number.isFinite(chapter) || !BOOKS[bookIndex]) return
        activeChapter = { book: BOOKS[bookIndex].name, bookIndex, chapter, at }
    }

    function command(all: string[], alone: number, at: number): VoiceHit | null {
        const text = all.join(" ")
        const step = STEP.exec(text)
        // "on its own": nothing but filler between the last pause and the command
        const onOwn = (matched: string) => all.slice(all.length - alone, all.length - words(matched).length).every((w) => FILLER.test(w))
        if (step) return { kind: "step", dir: /^(next|susunod|sunod)/.test(step[0]) ? 1 : -1, suggest: !onOwn(step[0]) }
        const cNextV = matchCustomPhrase(text, customPhrases?.nextVerse)
        if (cNextV) return { kind: "step", dir: 1, suggest: !onOwn(cNextV) }
        const cPrevV = matchCustomPhrase(text, customPhrases?.prevVerse)
        if (cPrevV) return { kind: "step", dir: -1, suggest: !onOwn(cPrevV) }
        const slideStep = SLIDE_STEP.exec(text)
        if (slideStep) return { kind: "slide_step", dir: /^(next|susunod|sunod)/.test(slideStep[0]) ? 1 : -1, suggest: !onOwn(slideStep[0]) }
        const cNextS = matchCustomPhrase(text, customPhrases?.nextSlide)
        if (cNextS) return { kind: "slide_step", dir: 1, suggest: !onOwn(cNextS) }
        const cPrevS = matchCustomPhrase(text, customPhrases?.prevSlide)
        if (cPrevS) return { kind: "slide_step", dir: -1, suggest: !onOwn(cPrevS) }
        if (activeChapter && at - activeChapter.at <= ACTIVE_CHAPTER_TTL_MS) {
            const rel = VERSE_IN_CHAPTER.exec(text)
            if (rel) {
                const vNum = Number(rel[1])
                if (vNum >= 1 && vNum <= 176) {
                    const phrase = rel[0].trim()
                    const directed = /^(go to|turn to|jump to|balik|read)/.test(phrase)
                    const key = `${activeChapter.bookIndex}:${activeChapter.chapter}:${vNum}:${vNum}`
                    const refStr = formatReference({ book: activeChapter.book, chapter: activeChapter.chapter, startVerse: vNum, endVerse: vNum })
                    const suggest = !directed && !onOwn(phrase)
                    if (!suggest && !fire(key, at)) return null
                    return { kind: "verse", reference: refStr, key, confidence: 0.85, suggest, hold: 0 }
                }
            }
        }
        const version = VERSION.exec(text)
        if (!version) return null
        const phrase = version[0].trim()
        // "sa Tagalog ang ibig sabihin" style talk: a bare "in X" / "sa X" must stand alone
        const asked = /^(can|could|give|read|basahin)/.test(phrase)
        return { kind: "version", want: NAMED[version[1]] || (/g[ao]l[ao]/.test(version[1]) ? "tagalog" : version[1]), suggest: !asked && !onOwn(phrase) }
    }

    function fire(key: string, at: number) {
        const before = shown.get(key)
        shown.set(key, at)
        return before === undefined || at - before >= DEDUPE_MS
    }

    function inSentence(text: string, reference: string, key: string, closed: boolean) {
        if (!EVERYDAY.test(reference) || REF_WORD.test(text)) return false
        const all = text.split(" ")
        const last = all[all.length - 1]
        // words after it: a count going on, or a sentence that is not the next reference
        if (options.detect(all.slice(0, -1).join(" "))?.key === key && !(closed && BOOKS.some((b) => b.name.toLowerCase().endsWith(last)))) return true
        let start = all.length - 1
        while (start > 0 && options.detect(all.slice(start).join(" "))?.key !== key) start--
        return !LEAD_IN.test(all.slice(Math.max(0, all.length - sincePause), start).join(" "))
    }

    // "John 316": split the number only when exactly one split is a verse that exists
    function splitJoined(said: string[]) {
        for (let i = said.length - 1; i > 0; i--) {
            if (!/^\d{3,4}$/.test(said[i]) || /^(19|20)\d\d$/.test(said[i])) continue // "proverbs 2024" is a year
            const book = said.slice(Math.max(0, i - 2), i).join(" ")
            if (options.detect(`${book} ${said[i]}`)) continue // it is a chapter (Psalm 119)
            const splits: string[][] = []
            for (let cut = 1; cut < said[i].length; cut++) {
                const parts = [said[i].slice(0, cut), said[i].slice(cut)]
                const hit = options.detect(`${book} ${parts.join(" ")}`)
                if (hit?.key.endsWith(`:${parts[0]}:${parts[1]}:${parts[1]}`) && verseTexts(hit.key).length) splits.push(parts)
            }
            if (splits.length === 1) return [...said.slice(0, i), ...splits[0], ...said.slice(i + 1)]
        }
        return said
    }

    // every translation of the first verse; empty when the reference does not exist
    function verseTexts(key: string) {
        const [book, chapter, start, end] = key.split(":").map(Number)
        if (!quotes?.textsOf(book + 1, chapter, end || start).length) return []
        return quotes.textsOf(book + 1, chapter, start)
    }

    // short forms are ordinary words too ("isa", "dan", "mark 2 3 joe said"): a full book name, or a book and then a number
    function nextReference(after: string[]) {
        const length = /^[123]$/.test(after[0]) ? 2 : 1
        const name = after.slice(0, length).join(" ")
        const next = after.length ? options.detect(`${name} 1 1`) : null
        if (!next || (EVERYDAY.test(next.reference) && !next.reference.startsWith("John "))) return false
        const full = BOOKS[Number(next.key.split(":")[0])].name.toLowerCase()
        return name === full || parseNumberAt(after, length) !== null
    }

    // a reference said without "chapter"/"verse": a pause or the verse being read after it shows it, other talk only offers it
    function bare(all: string[], key: string, reference: string, settled: boolean, loan: boolean, split: boolean): "show" | "offer" | "wait" | "none" {
        const texts = verseTexts(key)
        if (!texts.length) return "none"
        let end = 1
        while (end < all.length && options.detect(all.slice(0, end).join(" "))?.key !== key) end++
        let start = end - 1
        while (start > 0 && options.detect(all.slice(start, end).join(" "))?.key !== key) start--
        // a split number after a person's name may be a time or a room; "John 316" is the one everybody says
        if (split && PERSON.test(reference) && !reference.startsWith("John ")) return "offer"
        // a name, an everyday word ("the song one two") or Spanish-loan numbers: ordinary talk unless nothing but a lead-in came before
        // a split number is one word more than was heard
        const heard = sincePause + (split ? 1 : 0)
        const before = `${all.slice(Math.max(0, all.length - heard), start).join(" ")} `.replace(SCRIPTURE_SAYS, "").trim()
        const doubtful = (loan || PERSON.test(reference) || EVERYDAY.test(reference)) && !LEAD_IN.test(before)
        const after = all.slice(end)
        const read = after.length ? reading(after, texts) : "maybe"
        // the verse being read settles it
        if (read === "yes") return "show"
        // the next reference ends this one
        if (!doubtful && nextReference(after)) return "show"
        if (read === "no") return "offer"
        if (after.length && !settled) return "wait"
        return doubtful ? "offer" : "show"
    }

    function reference(settled: boolean, at: number): VoiceHit | null {
        const said = quotes ? splitJoined(line) : line
        const plain = applyNumbered(said.join(" ").toLowerCase())
        // "one John" may be First John or "that one, John ...": offer it, never show it by itself
        const text = applyNumbered(plain, NUMBERED_JOHN)
        const hit = options.detect(text)
        if (!hit || hit.endVerse === null) return null
        const last = said[said.length - 1]
        // words after the reference prove it ended
        const closed = !NUMBERISH.test(last) && options.detect(text.split(" ").slice(0, -1).join(" "))?.key === hit.key
        if (!closed && !settled) return null
        const before = said[said.length - 2] || ""
        // without the indexed Bible the verse cannot be checked, so the stricter rules below stay
        // (an index that lacks the whole book, e.g. New Testament only, cannot say either)
        const plainRef = Boolean(quotes?.textsOf(Number(hit.key.split(":")[0]) + 1, 1, 1).length) && !REF_WORD.test(text) && !/\d:\d/.test(text)
        const loan = Boolean((hit as { bareTagalogLoan?: boolean }).bareTagalogLoan)
        const verdict = plainRef ? bare(text.split(" "), hit.key, hit.reference, settled, loan, said !== line) : null
        if (verdict === "wait" || verdict === "none") return null
        // a lone digit can still grow: "1" then "6"
        const hold = closed ? 0 : OPEN_END.test(last) ? 900 : ((plainRef && /^\d$/.test(last)) || CAN_GROW.test(last)) && !OPEN_END.test(before) ? 350 : TEEN.test(last) && !OPEN_END.test(before) ? 450 : 0
        // the engine can drop the "one" of "one John"
        if (/^[123] John /.test(hit.reference)) heardNumberedJohn = true
        const maybeNumbered = heardNumberedJohn && /^John [1-5]:/.test(hit.reference)
        const unsure = verdict ? verdict === "offer" : loan || inSentence(text, hit.reference, hit.key, !!closed)
        const suggest = unsure || maybeNumbered || TWO_VERSES.test(text) || TWO_NUMBERS.test(text) || text !== plain || (/:1$/.test(hit.reference) && /\bone\b/.test(text) && !VERSE_WORD.test(text))
        if (!hold) {
            line = closed ? [last] : [] // the word that closed it may be the next book
            spokenRefAt = at
            recordActiveChapter(hit.reference, hit.key, at)
            // an offer does not count as shown: said properly, the same verse still goes out
            if (suggest ? at - (shown.get(hit.key) ?? -Infinity) < DEDUPE_MS : !fire(hit.key, at)) return null
        }
        return { kind: "verse", reference: hit.reference, key: hit.key, confidence: hit.confidence, suggest, hold }
    }

    function quote(at: number): VoiceHit | null {
        const found = quotes?.(line.slice(-24))
        if (!found || found.run < SUGGEST_RUN || found.lead < 1) return null
        const { verse } = found
        const bookIndex = verse.book - 1
        const key = `${bookIndex}:${verse.chapter}:${verse.verse}:${verse.verse}`
        // right after a spoken reference the pastor is reading around it: do not jump away on text alone
        const sure = found.run >= SHOW_RUN && found.lead >= LEAD && !found.parallel && at - spokenRefAt > 10_000
        if (sure) {
            if (!fire(key, at)) return null
        } else {
            if (shown.has(key) || offered.has(key)) return null
            offered.add(key)
        }
        const reference = formatReference({ book: BOOKS[bookIndex].name, chapter: verse.chapter, startVerse: verse.verse, endVerse: verse.verse })
        if (sure) recordActiveChapter(reference, key, at)
        return { kind: "verse", reference, key, confidence: sure ? 0.9 : 0.6, suggest: !sure, hold: 0, quoted: true }
    }

    function paraphrase(at: number): VoiceHit | null {
        if (!semantic || at - spokenRefAt <= 10_000) return null
        const found = semantic.matchParaphrase(line.slice(-24))
        if (!found) return null
        if (shown.has(found.key) || offered.has(found.key)) return null
        offered.add(found.key)
        // Strict safety: semantic/paraphrase matches are ALWAYS suggest-only, never auto-shown.
        return { kind: "verse", reference: found.reference, key: found.key, confidence: found.confidence, suggest: true, hold: 0, quoted: true }
    }

    function gap(at: number) {
        if (at - lastAt > NEW_LINE_MS) line = []
        if (at - lastAt > PAUSE_MS) sincePause = 0
    }

    return {
        setQuotes(next: ReturnType<typeof createQuoteIndex> | null) {
            quotes = next
        },
        setSemantic(next: SemanticIndex | null) {
            semantic = next
        },
        setCustomPhrases(next?: CustomVoicePhrases | null) {
            customPhrases = next || null
        },
        // a held verse that did go out, or one that was blocked and may be said again
        commit(key: string, at: number) {
            shown.set(key, at)
            line = []
        },
        forget(key: string) {
            shown.delete(key)
        },
        reset() {
            line = []
            shown.clear()
            offered.clear()
            heardNumberedJohn = false
            peekedAt = 0
            spokenRefAt = -Infinity
            activeChapter = null
        },
        // a partial (not yet committed) result: only commands are safe to act on this early
        peek(partial: string, at: number): VoiceHit[] {
            const extra = words(partial)
            const all = [...line, ...extra]
            const quiet = at - lastAt > PAUSE_MS
            let found = command(all, (quiet ? 0 : sincePause) + extra.length, at)
            // the engine can split a word across two results: "ver" + "se"
            if (!found && line.length && extra.length) found = command([...line.slice(0, -1), line[line.length - 1] + extra[0], ...extra.slice(1)], (quiet ? 0 : sincePause) + extra.length - 1, at)
            if (!found || found.suggest || found.kind !== "step") return []
            peekedAt = at
            line = []
            saidSinceAct = 0
            return [found]
        },
        // committed words; settled = the speaker went quiet after them; glue = continues the previous word
        hear(fragment: string, meta: { at: number; settled?: boolean; glue?: boolean }): VoiceHit[] {
            const added = words(fragment)
            gap(meta.at)
            lastAt = meta.at
            if (meta.glue && added.length && line.length) line[line.length - 1] += added.shift()
            line = [...line, ...added].slice(-40)
            sincePause += added.length
            if (!line.length) return []

            if (peekedAt && meta.at - peekedAt < 1500) {
                // the words of a command already acted on arrive again as committed text
                if (STEP.test(line.join(" "))) line = []
                else if (++saidSinceAct < 6) return []
                peekedAt = 0
                return []
            }
            peekedAt = 0

            const spoken = reference(!!meta.settled, meta.at)
            if (spoken) return [spoken]

            const found = command(line, sincePause, meta.at)
            // a command waits for silence, so "next verse says..." mid sentence can be told apart
            if (found && meta.settled) {
                line = []
                return [found]
            }

            const quoted = quote(meta.at)
            if (quoted?.kind === "verse" && !quoted.suggest) line = []
            if (quoted) return [quoted]

            if (meta.settled) {
                const semi = paraphrase(meta.at)
                if (semi) return [semi]
            }
            return []
        }
    }
}
