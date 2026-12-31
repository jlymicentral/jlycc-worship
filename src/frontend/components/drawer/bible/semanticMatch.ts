// P2 #8 & #9: Offline semantic / paraphrase Bible matcher (pure TF-IDF + light stemming + biblical synonyms).
// Safety rule: live paraphrase hits are ALWAYS suggest-only (confidence < 0.8), never auto-shown on screen.
import { BOOKS, formatReference } from "./listenDetector"
import { BATCH, runNow } from "./slices"
import type { QuoteVerse } from "./voice"

const STOP_WORDS = new Set([
    "the", "and", "for", "that", "this", "with", "from", "have", "has", "had", "were", "was", "are", "but", "not", "you", "your", "our", "their", "his", "her", "its", "they", "them", "who", "whom", "which", "what", "when", "where", "why", "how", "will", "shall", "would", "could", "should", "can", "may", "might", "unto", "into", "upon", "over", "under", "about", "after", "before", "then", "than", "also", "just", "very", "more", "most", "some", "such", "only", "even", "because", "while", "there", "here", "been", "being", "does", "did", "doing", "said", "says", "say", "him", "she", "out", "all", "any", "one", "two", "now", "let", "too", "yet", "nor", "off", "own",
    // Tagalog / Filipino common particles
    "ang", "mga", "ng", "sa", "na", "ay", "at", "ito", "iyan", "iyon", "siya", "sila", "tayo", "kami", "kayo", "niya", "nila", "natin", "namin", "inyo", "ako", "ikaw", "mo", "ko", "po", "ho", "din", "rin", "lang", "lamang", "pero", "kasi", "dahil", "kapag", "kung", "para", "naman", "talaga", "yung", "ung", "sabi", "ni"
])

// Small high-signal biblical concept canonicalization so paraphrases match across translations
const SYNONYMS: Record<string, string> = {
    afraid: "fear", feared: "fear", fearful: "fear", terror: "fear", dread: "fear",
    anxious: "worry", anxiety: "worry", worries: "worry", worried: "worry", care: "worry",
    forgive: "forgive", forgiven: "forgive", forgives: "forgive", forgiveness: "forgive", pardon: "forgive",
    shepherd: "shepherd", flock: "shepherd", pasture: "shepherd",
    strength: "strong", strengthen: "strong", strengthens: "strong", mighty: "strong", power: "strong",
    heal: "heal", healed: "heal", healing: "heal", heals: "heal", cure: "heal",
    love: "love", loved: "love", loves: "love", loving: "love", charity: "love",
    believe: "faith", believes: "faith", believed: "faith", believing: "faith", trust: "faith", trusts: "faith", faithful: "faith",
    eternal: "everlasting", forever: "everlasting",
    save: "salvation", saved: "salvation", saves: "salvation", savior: "salvation", saviour: "salvation",
    repent: "repent", repented: "repent", repentance: "repent",
    sin: "sin", sins: "sin", sinned: "sin", sinful: "sin", iniquity: "sin", transgression: "sin",
    pray: "pray", prayer: "pray", prayers: "pray", praying: "pray",
    peace: "peace", peaceful: "peace", calm: "peace", rest: "peace",
    joy: "joy", rejoice: "joy", glad: "joy", gladness: "joy", happy: "joy",
    begotten: "only", son: "son", child: "son", children: "son",
    want: "lack", need: "lack", lacking: "lack",
    perish: "die", died: "die", death: "die", dead: "die",
    life: "life", live: "life", living: "life", alive: "life",
    god: "god", lord: "god", father: "god", yahweh: "god",
    jesus: "christ", christ: "christ", messiah: "christ",
    spirit: "spirit", ghost: "spirit",
    blessed: "bless", blessing: "bless", blessings: "bless",
    grace: "grace", mercy: "grace", merciful: "grace", compassion: "grace",
    heart: "heart", soul: "heart", mind: "heart"
}

export function normalizeSemanticToken(raw: string): string | null {
    const w = raw.toLowerCase().replace(/[^a-z\p{L}]/gu, "")
    if (w.length < 3 || STOP_WORDS.has(w)) return null
    if (SYNONYMS[w]) return SYNONYMS[w]
    let stem = w
    if (stem.length > 5 && stem.endsWith("ing")) stem = stem.slice(0, -3)
    else if (stem.length > 4 && stem.endsWith("ed")) stem = stem.slice(0, -2)
    else if (stem.length > 4 && stem.endsWith("es")) stem = stem.slice(0, -2)
    else if (stem.length > 4 && stem.endsWith("s")) stem = stem.slice(0, -1)
    return SYNONYMS[stem] || stem
}

export function semanticTokens(text: string): string[] {
    const raw = String(text || "")
        .toLowerCase()
        .replace(/[’']/g, "")
        .match(/[\p{L}]+/gu) || []
    const out: string[] = []
    for (const w of raw) {
        const tok = normalizeSemanticToken(w)
        if (tok) out.push(tok)
    }
    return out
}

export interface SemanticHit {
    verse: QuoteVerse
    reference: string
    key: string
    score: number // 0..1 raw cosine similarity
    confidence: number // capped <= 0.72 so it is NEVER auto-shown
    matchedTerms: string[]
}

export interface SemanticIndex {
    matchParaphrase(saidWords: string[]): SemanticHit | null
    searchMeaning(query: string, limit?: number): SemanticHit[]
}

export const createSemanticIndex = (verses: QuoteVerse[]): SemanticIndex => runNow(buildSemanticIndex(verses))

export function* buildSemanticIndex(verses: QuoteVerse[]): Generator<void, SemanticIndex> {
    const n = verses.length
    const docFreq = new Map<string, number>()
    const postings = new Map<string, number[]>()
    const verseTerms: Set<string>[] = new Array(n)

    for (let i = 0; i < n; i++) {
        if (i % BATCH === 0) yield
        const set = new Set(semanticTokens(verses[i].text))
        verseTerms[i] = set
        for (const t of set) {
            docFreq.set(t, (docFreq.get(t) || 0) + 1)
            const list = postings.get(t)
            if (list) list.push(i)
            else postings.set(t, [i])
        }
    }

    const idf = (term: string) => {
        const df = docFreq.get(term)
        if (!df) return 0
        return Math.log((n + 1) / (df + 1)) + 1
    }

    const docNorm = new Float64Array(n)
    for (let i = 0; i < n; i++) {
        if (i % BATCH === 0) yield
        let sum = 0
        for (const t of verseTerms[i]) {
            const w = idf(t)
            sum += w * w
        }
        docNorm[i] = Math.sqrt(sum) || 1
    }

    function scoreQuery(queryTerms: Set<string>, minTerms: number, minScore: number, limit: number): SemanticHit[] {
        if (queryTerms.size < minTerms || n === 0) return []
        let qNormSq = 0
        const dot = new Map<number, number>()
        const matched = new Map<number, string[]>()

        for (const t of queryTerms) {
            const w = idf(t)
            if (w <= 0) continue
            qNormSq += w * w
            const list = postings.get(t)
            if (!list) continue
            const w2 = w * w
            for (const idx of list) {
                dot.set(idx, (dot.get(idx) || 0) + w2)
                const arr = matched.get(idx)
                if (arr) arr.push(t)
                else matched.set(idx, [t])
            }
        }
        const qNorm = Math.sqrt(qNormSq)
        if (!qNorm) return []

        const bestByRef = new Map<string, SemanticHit>()
        for (const [idx, dotVal] of dot) {
            const terms = matched.get(idx) || []
            if (terms.length < minTerms) continue
            const score = dotVal / (qNorm * docNorm[idx])
            if (score < minScore) continue
            const v = verses[idx]
            const bookIndex = v.book - 1
            const bookName = BOOKS[bookIndex]?.name
            if (!bookName) continue
            const key = `${bookIndex}:${v.chapter}:${v.verse}:${v.verse}`
            const prev = bestByRef.get(key)
            if (prev && prev.score >= score) continue
            bestByRef.set(key, {
                verse: v,
                reference: formatReference({ book: bookName, chapter: v.chapter, startVerse: v.verse, endVerse: v.verse }),
                key,
                score: Math.round(score * 1000) / 1000,
                confidence: Math.min(0.72, Math.round(score * 0.85 * 100) / 100),
                matchedTerms: terms
            })
        }

        return [...bestByRef.values()].sort((a, b) => b.score - a.score).slice(0, limit)
    }

    return {
        // Strict paraphrase matcher for live sermon listening: requires >=3 matched concepts, >=0.42 cosine, clear margin
        matchParaphrase(saidWords: string[]): SemanticHit | null {
            const qTerms = new Set(semanticTokens(saidWords.join(" ")))
            if (qTerms.size < 4) return null
            const top = scoreQuery(qTerms, 3, 0.42, 2)
            if (!top.length) return null
            const [first, second] = top
            if (second && first.score - second.score < 0.08) return null
            return first
        },
        // Ranked meaning search for Scripture search box: more permissive (>=1 term, >=0.12 score)
        searchMeaning(query: string, limit = 15): SemanticHit[] {
            const qTerms = new Set(semanticTokens(query))
            return scoreQuery(qTerms, Math.min(2, qTerms.size || 1), 0.12, limit)
        }
    }
}
