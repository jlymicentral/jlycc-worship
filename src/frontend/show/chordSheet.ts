// Chords written above lyrics become inline [C] chords, stored on the line and never in the projected text. Pure.
import { uid } from "uid"
import type { Chords } from "../../types/Show"

const CHORD_ROOT = "[A-G][#b♭♯]?"
const CHORD_QUAL = "(?:(?:maj|min|m|M|sus|add|dim|aug|△|Δ|ø|°|\\+|-)\\d{0,2}|no\\d{1,2})"
const CHORD_ACC = "[#b♭♯]\\d{1,2}"
const CHORD_PAREN_ITEM = `(?:${CHORD_QUAL}|${CHORD_ACC})`
const CHORD_PAREN = `\\((?:${CHORD_PAREN_ITEM}|\\d{1,2})(?:[,\\s/]+(?:${CHORD_PAREN_ITEM}|\\d{1,2})|${CHORD_PAREN_ITEM})*\\)`
const CHORD_MOD = `(?:${CHORD_QUAL}|${CHORD_ACC}|${CHORD_PAREN})`
const CHORD_NUM = "(?:\\d{1,2}(?:\\/\\d{1,2})?|\\/\\d{1,2})"
const CHORD_BASS = `(?:\\/${CHORD_ROOT}(?:maj|min|m|M|\\d)?)`
const CHORD_CORE = `(?:N\\.?\\s?C\\.?|${CHORD_ROOT}${CHORD_NUM}?${CHORD_MOD}*${CHORD_BASS}?)`
const CHORD = new RegExp(`^[|\\[(<{]*${CHORD_CORE}(?:-${CHORD_CORE})?[\\])>}|*.,;:^~→]*$`)
const CHORD_LOWER_CORE = `(?:[a-g][#b]?(?:(?:maj|min|m|sus|add|dim|aug)\\d{0,2}|\\d{1,2})?(?:\\/[a-g][#b]?)?)`
const CHORD_LOWER = new RegExp(`^[|\\[(<{]*${CHORD_LOWER_CORE}(?:-${CHORD_LOWER_CORE})?[\\])>}|*.,;:^~→]*$`)
const CHORD_DECORATION = /^(?:\|+:?|:\|+|\/+|\\+|–|—|-+|%|~|→|->|>|\^|(?:[([|]*)(?:x\d+|\d+x|repeat(?:\s*\d*x?)?)(?:[\])|]*)|\*+|\.+)$/i
const CHORD_LINE_PREFIX = /^(?:(?:intro|outro|verse|chorus|pre[-\s]?chorus|last\s+chorus|bridge|interlude|instrumental|solo|tag|turnaround|vamp|ending|coda|refrain|channel|hook|riff|fill|band|inst\.?)(?:\s*\d+)?|key\s*:|capo\s+\d+\s*:?|\d+x|x\d+)\s*:?\s+/i
const AMBIGUOUS_CONTEXT_CHORDS = /^(?:amin|amaj)$/i
const NEVER_CHORD_WORDS = /^ano$/i
const LOWERCASE_WORDS = new Set(["a", "am", "an", "as", "at", "be", "by", "do", "ed", "fa", "go", "if", "in", "is", "it", "me", "my", "no", "of", "on", "or", "so", "to", "up", "us", "we", "ad", "add", "bad", "bag", "bed", "beg", "cab", "cad", "dab", "dad", "fad", "fed", "gab", "gag"])

const stripTokenDecorations = (token: string) => token.replace(/^[|\[(<{]+|[|\])>}.*,;:^~→]+$/g, "")
const stripOuterBrackets = (token: string) => (token.startsWith("[") && token.endsWith("]") ? token.slice(1, -1) : token)

export function isChordToken(raw: string): boolean {
    const token = raw.trim()
    if (!token || !CHORD.test(token)) return false
    const core = stripTokenDecorations(token)
    if (!core || AMBIGUOUS_CONTEXT_CHORDS.test(core) || NEVER_CHORD_WORDS.test(core)) return false
    return true
}

function isContextChordToken(raw: string): boolean {
    const token = raw.trim()
    if (!token || !CHORD.test(token)) return false
    return AMBIGUOUS_CONTEXT_CHORDS.test(stripTokenDecorations(token))
}

function isLowercaseChordToken(raw: string): boolean {
    const token = raw.trim()
    if (!token || !CHORD_LOWER.test(token)) return false
    const core = stripTokenDecorations(token)
    if (!core || AMBIGUOUS_CONTEXT_CHORDS.test(core) || NEVER_CHORD_WORDS.test(core) || LOWERCASE_WORDS.has(core.toLowerCase())) return false
    return true
}

function stripChordLinePrefix(text: string): string {
    return text.replace(CHORD_LINE_PREFIX, "")
}

// "-> Koro 2" at the end of a chord line says where the song goes next
const TRAILING_CUE = /\s*(?:->|→)\s*(?:intro|outro|verse|chorus|koro|pre[-\s]?chorus|bridge|refrain|interlude|instrumental|tag|coda|ending)(?:\s*\d+)?\s*$/i

export function isChordLine(text: string): boolean {
    const trimmed = String(text || "").trim()
    if (!trimmed) return false
    const body = stripChordLinePrefix(trimmed).replace(TRAILING_CUE, "").trim()
    const words = body.split(/\s+/).filter(Boolean)
    if (!words.length) return false
    // A single bare "A" (including "(A)", "A.", etc.) is an English word/label, not a chord line
    if (words.length === 1 && stripTokenDecorations(words[0]) === "A") return false
    // a lone "?" is a chord the author was unsure of: only beside two or more real ones
    const unsureOk = words.filter(isChordToken).length >= 2
    if (words.some(isChordToken) && words.every((word) => isChordToken(word) || isContextChordToken(word) || CHORD_DECORATION.test(word) || (word === "?" && unsureOk) || (word === "x" && (unsureOk || body.includes("|"))))) return true
    // All-lowercase chord line (e.g. "g d em"): require at least 2 chord tokens, none a common word
    const lowerCount = words.filter(isLowercaseChordToken).length
    return lowerCount >= 2 && words.every((word) => isLowercaseChordToken(word) || CHORD_DECORATION.test(word))
}

/** isChordLine for one line of a whole text: a lone "A" is a chord only where the text already has chord lines. */
export function chordLineTest(lines: string[]) {
    const sheet = lines.some((line) => isChordLine(line))
    return (line: string) => isChordLine(line) || (sheet && line.trim() === "A")
}

/** Recognizes any bracket content ([...]) that represents a chord, chord sequence, or chord marker, regardless of length. */
export function isChordBracket(content: string): boolean {
    const trimmed = String(content || "").trim()
    if (!trimmed) return false
    if (isChordToken(trimmed)) return true
    if (CHORD_DECORATION.test(trimmed)) return true
    if (/^N\.?\s+C\.?$/i.test(trimmed)) return true
    if (/^(?:repeat\s*\d*x?|\d+x|x\d+)$/i.test(trimmed)) return true
    return isChordLine(trimmed)
}

/** Strips only [Chord] bracket tokens recognized by the shared parser (safe for non-song text like announcements/sermons). */
export function stripChordBrackets(text: string): string {
    if (!text || !text.includes("[")) return text
    return text.replace(/\[([^\]]+)\]/g, (match, inner) => (isChordBracket(inner) ? "" : match))
}

/** Final-output safety guard for songs: never print a chord line or a bracket token recognized as a chord. */
export function stripChordsForOutput(text: string): string {
    if (!text) return text
    if (isChordLine(text)) return ""
    return stripChordBrackets(text)
}

export function parseChordLine(text: string) {
    const chords: Chords[] = []
    const prefixMatch = CHORD_LINE_PREFIX.exec(text)
    const startOffset = prefixMatch ? prefixMatch[0].length : 0
    const body = text.slice(startOffset)
    const words = body.trim().split(/\s+/).filter(Boolean)
    const hasClearChord = words.some(isChordToken)
    const allowLower = !hasClearChord && words.filter(isLowercaseChordToken).length >= 2
    for (const found of body.matchAll(/\S+/g)) {
        const raw = found[0]
        if (!isChordToken(raw) && !(hasClearChord && isContextChordToken(raw)) && !(allowLower && isLowercaseChordToken(raw))) continue
        const key = stripOuterBrackets(raw)
        if (key) chords.push({ id: uid(5), key, pos: startOffset + found.index! })
    }
    return chords
}

// keeps a line of chords alone from reading as a [Section] header
const ONLY_CHORDS = "\u200b"
const isHeader = (line: string) => /^\s*\[[^\]]*\]\s*$/.test(line)

const tags = (keys: string[]) => keys.map((key) => `[${key}]`).join("")

function merge(chordLine: string, lyric: string) {
    let text = lyric
    for (const { pos, key } of parseChordLine(chordLine).reverse()) text = `${text.slice(0, pos).padEnd(pos)}[${key}]${text.slice(pos)}`
    return text
}

export function inlineChords(lyrics: string) {
    const lines = String(lyrics || "")
        .replace(/\r\n?/g, "\n")
        .replace(/\t/g, "    ")
        .split("\n")
    const isChords = chordLineTest(lines)
    if (!lines.some((line) => isChords(line))) return lines.join("\n")

    const isLyric = (line: string | undefined) => !!line?.trim() && !isHeader(line) && !isChords(line)
    const out: string[] = []
    // chords with no words under them, waiting for a line of their section to join
    let alone: string[] = []
    let sectionStart = 0
    const endSection = () => {
        if (!alone.length) return
        const last = out.length - 1
        if (last >= sectionStart && isLyric(out[last].replace(/\[[^\]]*\]/g, ""))) out[last] += ` ${tags(alone)}`
        else out.push(ONLY_CHORDS + tags(alone))
        alone = []
    }

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i]
        if (!line.trim() || isHeader(line)) {
            endSection()
            out.push(line)
            sectionStart = out.length
        } else if (!isChords(line)) {
            out.push(tags(alone) + line)
            alone = []
        } else if (isLyric(lines[i + 1])) {
            out.push(tags(alone) + merge(line, lines[++i]))
            alone = []
        } else alone.push(...parseChordLine(line).map((c) => c.key))
    }
    endSection()
    return out.join("\n")
}

// "[G]Ama [C]namin" as text and chord positions; any bracket recognized as a chord becomes a chord regardless of length
export function splitChords(line: string, options: { keepUnknownAsChords?: boolean } = {}) {
    let text = ""
    const chords: Chords[] = []
    const stripped: string[] = []
    line.split(/(\[[^\]]*\])/).forEach((part) => {
        const inner = /^\[([^\]]+)\]$/.exec(part)?.[1]
        if (!inner) {
            text += part
            return
        }
        if (isChordBracket(inner)) {
            chords.push({ id: uid(5), key: inner.trim(), pos: text.length })
        } else if (inner.length <= 16 && !/\s/.test(inner)) {
            if (options.keepUnknownAsChords) chords.push({ id: uid(5), key: inner, pos: text.length })
            else stripped.push(part)
        } else {
            text += part
        }
    })
    return { text, chords, stripped }
}

/** Finds short unrecognized bracket tokens in lyric lines (ignores section headers). */
export function findUnknownChordTokens(lyrics: string): string[] {
    const found = new Set<string>()
    for (const line of String(lyrics || "").split(/\r?\n/)) {
        if (!line.trim() || isHeader(line)) continue
        for (const token of splitChords(line).stripped) found.add(token)
    }
    return [...found]
}
