// P2 #9: Offline ranked meaning/concept Bible search reusing semanticMatch.ts (zero network, XSS-safe highlights).
import { createSemanticIndex, normalizeSemanticToken } from "./semanticMatch"
import type { QuoteVerse } from "./voice"

export interface MeaningSearchResult {
    book: number
    chapter: number
    reference: string
    verse: { number: number; text: string }
    matchPercent: number
    matchedTerms: string[]
}

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

export function highlightMatchedWords(text: string, matchedTerms: string[]): string {
    const clean = String(text || "").replace(/<[^>]+>/g, "")
    if (!matchedTerms.length) return escapeHtml(clean)
    const wanted = new Set(matchedTerms)
    return escapeHtml(clean).replace(/[\p{L}]+/gu, (word) => {
        const tok = normalizeSemanticToken(word)
        return tok && wanted.has(tok) ? `<mark class="meaning-hl">${word}</mark>` : word
    })
}

let cachedVersesRef: QuoteVerse[] | null = null
let cachedIndex: ReturnType<typeof createSemanticIndex> | null = null

export function meaningSearchVerses(query: string, verses: QuoteVerse[], limit = 15): MeaningSearchResult[] {
    if (!query.trim() || !verses.length) return []
    if (cachedVersesRef !== verses || !cachedIndex) {
        cachedVersesRef = verses
        cachedIndex = createSemanticIndex(verses)
    }
    return cachedIndex.searchMeaning(query, limit).map((hit) => ({
        book: hit.verse.book,
        chapter: hit.verse.chapter,
        reference: hit.reference,
        verse: { number: hit.verse.verse, text: hit.verse.text },
        matchPercent: Math.min(99, Math.max(10, Math.round(hit.score * 100))),
        matchedTerms: hit.matchedTerms
    }))
}
