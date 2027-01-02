import { inlineChords, chordLineTest, isChordLine, splitChords } from "../show/chordSheet"
import { uid } from "uid"
import type { Show, Slide, TrimmedShows } from "../../types/Show"
import { ShowObj } from "../classes/Show"
import { DEFAULT_ITEM_STYLE } from "../components/edit/scripts/itemHelpers"
import { setQuickAccessMetadata } from "../components/helpers/setShow"
import { checkName } from "../components/helpers/show"
import { prepareSongShow } from "../show/twoLines"
import type { Categories } from "../../types/Tabs"

export interface DetectedSection {
    key: string
    label: string
    globalGroup: string
    lines: string[]
    count: number
}

export interface StructuredLyrics {
    sections: DetectedSection[]
    layoutOrder: number[] // indexes into sections[]
}

const SECTION_HEADER_RE = /^\[?\s*(verse|chorus|pre-?chorus|bridge|tag|outro|intro|ending|hook|refrain)(?:\s*\d+)?(?:\s*\(?(?:x\s*\d+|\d+\s*x)\)?)?\s*:?\s*\]?$/i
const HEADER_REPEAT_RE = /\s*\(?(?:x\s*(\d+)|(\d+)\s*x)\)?\s*$/i
const YT_URL_INLINE_RE = /(?:https?:\/\/)?(?:(?:www|m|music)\.)?(?:youtube\.com\/(?:watch\?[^\s]*?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})(?:[^\s]*)?/i
const ANY_HTTP_URL_RE = /^(?:https?:\/\/\S+|www\.\S+\.\S+)$/i
const STANDALONE_URL_LINE_RE = /^(?:https?:\/\/\S+|(?:www\.|m\.|music\.)?(?:youtube\.com\/\S+|youtu\.be\/\S+)|www\.\S+\.\S+)$/i
const INLINE_URL_RE = /(?:https?:\/\/\S+|(?:www\.|m\.|music\.)?(?:youtube\.com\/\S+|youtu\.be\/\S+)|www\.\S+\.\S+)/gi
const WHOLE_LINE_JUNK_RE = /^(?:[♪♫\s]+|(?:\[|\()\s*(?:music|applause|laughter|cheering|singing|instrumental|crowd|audience)\s*(?:\]|\))[\s♪♫]*)+$/i
const SRT_CUE_RE = /^\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d+)?\s*-->\s*\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d+)?.*$/
const STANDALONE_TS_RE = /^(?:[\[(]\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d+)?[\])]|0\d?:\d{2}(?::\d{2})?(?:[.,]\d+)?|\d{1,2}:\d{2}:\d{2}(?:[.,]\d+)?)$/
const LEADING_TS_RE = /^(?:(?:[\[(]\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d+)?[\])]|0\d?:\d{2}(?::\d{2})?(?:[.,]\d+)?|\d{1,2}:\d{2}:\d{2}(?:[.,]\d+)?)\s*[-–—]?\s*)+/
const ANY_TS_START_RE = /^[\[(]?(\d{1,2}):([0-5]\d)(?::([0-5]\d))?(?:[.,]\d+)?[\])]?(?:\s*[-–—]?\s*|$)/
const ANY_STANDALONE_TS_RE = /^[\[(]?\d{1,2}:[0-5]\d(?::[0-5]\d)?(?:[.,]\d+)?[\])]?$/
const ANY_LEADING_TS_RE = /^(?:[\[(]?\d{1,2}:[0-5]\d(?::[0-5]\d)?(?:[.,]\d+)?[\])]?\s*[-–—]?\s*)+/
const MAX_WRAP_CHARS = 64

export type PasteInputKind = { kind: "empty" } | { kind: "youtube"; url: string } | { kind: "other-url" } | { kind: "text"; text: string }

function parseTimestampSeconds(trimmed: string): number | null {
    const m = trimmed.match(ANY_TS_START_RE)
    if (!m) return null
    const a = Number(m[1])
    const b = Number(m[2])
    const c = m[3] !== undefined ? Number(m[3]) : null
    return c !== null ? a * 3600 + b * 60 + c : a * 60 + b
}

/** True when a paste has multiple non-decreasing timestamps (YouTube transcript panel format), so any minute value is stripped. */
function hasTranscriptTimestamps(rawLines: string[]): boolean {
    const times: number[] = []
    for (const raw of rawLines) {
        const trimmed = raw.trim()
        if (!trimmed || SRT_CUE_RE.test(trimmed)) continue
        const sec = parseTimestampSeconds(trimmed)
        if (sec !== null) times.push(sec)
    }
    if (times.length < 2) return false
    for (let i = 1; i < times.length; i++) {
        if (times[i] < times[i - 1]) return false
    }
    return times[times.length - 1] > times[0]
}

/** Classifies a single unified paste box input: YouTube URL (with/without scheme or share title+URL), non-YouTube URL, or lyrics text. */
export function classifyPasteInput(raw: string): PasteInputKind {
    const trimmed = String(raw || "").trim()
    if (!trimmed) return { kind: "empty" }
    const lines = trimmed
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
    if (lines.length === 1) {
        const yt = lines[0].match(YT_URL_INLINE_RE)
        if (yt) {
            const url = /^https?:\/\//i.test(yt[0]) ? yt[0] : `https://${yt[0]}`
            return { kind: "youtube", url }
        }
        if (ANY_HTTP_URL_RE.test(lines[0])) return { kind: "other-url" }
    } else if (lines.length <= 3) {
        const ytMatch = lines.map((l) => l.match(YT_URL_INLINE_RE)).find(Boolean)
        const nonUrlLines = lines.filter((l) => !STANDALONE_URL_LINE_RE.test(l))
        if (ytMatch && nonUrlLines.length <= 2 && nonUrlLines.every((l) => l.length <= 120)) {
            const url = /^https?:\/\//i.test(ytMatch[0]) ? ytMatch[0] : `https://${ytMatch[0]}`
            return { kind: "youtube", url }
        }
    }
    return { kind: "text", text: trimmed }
}

function wrapLongLine(line: string, maxChars = MAX_WRAP_CHARS): string[] {
    if (line.length <= maxChars || SECTION_HEADER_RE.test(line) || isChordLine(line)) return [line]
    const words = line.split(/\s+/).filter(Boolean)
    if (words.length <= 1) return [line]
    const out: string[] = []
    let buf = ""
    for (const word of words) {
        if (buf && buf.length + 1 + word.length > maxChars) {
            out.push(buf)
            buf = word
        } else {
            buf = buf ? `${buf} ${word}` : word
        }
    }
    if (buf) out.push(buf)
    return out
}

/**
 * Cleans pasted lyrics or YouTube captions while preserving chord-line spacing, real repeated lines, and Bible refs.
 * Deduplication of consecutive identical lines runs ONLY when opts.dedupe is true (YouTube captions).
 */
export function cleanPastedLyrics(raw: string, opts: { dedupe?: boolean; linesPerSlide?: number } = {}): string {
    const dedupe = Boolean(opts.dedupe)
    const src = String(raw || "").replace(/\r\n?/g, "\n")
    const rawLines = src.split("\n")
    const stripAllTs = hasTranscriptTimestamps(rawLines)
    const standaloneTsRe = stripAllTs ? ANY_STANDALONE_TS_RE : STANDALONE_TS_RE
    const leadingTsRe = stripAllTs ? ANY_LEADING_TS_RE : LEADING_TS_RE
    const cleaned: string[] = []
    let prevKey = ""

    const isChords = chordLineTest(rawLines)
    for (let i = 0; i < rawLines.length; i++) {
        let rawLine = rawLines[i]
        let trimmed = rawLine.trim()
        // a heading ends the stanza; "[Intro] G D" keeps only its chords
        const afterHeading = rawLine.replace(LEADING_HEADING_RE, "")
        if (afterHeading !== rawLine && !isChords(trimmed) && isChords(afterHeading)) trimmed = (rawLine = afterHeading.replace(/^\s/, "")).trim()
        if (!trimmed || META_LINE_RE.test(trimmed) || (HEADING_LINE_RE.test(trimmed) && !isChords(trimmed))) {
            if (cleaned.length && cleaned[cleaned.length - 1] !== "") cleaned.push("")
            prevKey = ""
            continue
        }
        // Preserve chord lines verbatim (spacing encodes alignment above lyrics)
        if (isChords(rawLine)) {
            cleaned.push(rawLine.trimEnd())
            prevKey = ""
            continue
        }
        // Skip standalone URL lines, SRT cue numbers/ranges, standalone timestamps, and whole-line junk ([Music], (Applause))
        if (STANDALONE_URL_LINE_RE.test(trimmed)) continue
        if (SRT_CUE_RE.test(trimmed) || standaloneTsRe.test(trimmed)) continue
        if (/^\d+$/.test(trimmed) && SRT_CUE_RE.test((rawLines[i + 1] || "").trim())) continue
        if (WHOLE_LINE_JUNK_RE.test(trimmed)) continue

        // Preserve leading and internal spacing for lyric lines directly under a chord line so chord columns stay aligned
        const underChord = cleaned.length > 0 && isChords(cleaned[cleaned.length - 1])
        if (underChord) {
            const kept = rawLine.replace(INLINE_URL_RE, "").replace(/[♪♫]/g, "").trimEnd()
            if (!kept.trim() || WHOLE_LINE_JUNK_RE.test(kept.trim())) continue
            cleaned.push(kept)
            prevKey = ""
            continue
        }

        const stripped = trimmed
            .replace(INLINE_URL_RE, "")
            .replace(/[♪♫]/g, "")
            .replace(leadingTsRe, "")
            .replace(/\s+/g, " ")
            .trim()
        if (!stripped || WHOLE_LINE_JUNK_RE.test(stripped)) continue

        if (dedupe) {
            const key = normalizeStanza([stripped])
            if (key && key === prevKey) continue
            prevKey = key
        }
        cleaned.push(...wrapLongLine(stripped))
    }

    while (cleaned.length && cleaned[cleaned.length - 1] === "") cleaned.pop()

    return toBlocks(cleaned, opts.linesPerSlide || 2)
}

// Headings are dropped from fetched or pasted lyrics. A whole [..] line is one in any language ("[Coro]",
// "[Part I: Title]"). Whole lines in () are often sung, so () and bare text must be a section name with only
// a number, repeat mark or colon.
const SECTION_WORD = "(?:(?:pre|post|last|final|guitar|piano)[-\\s]?)?(?:intro|outro|verse|chorus|koro|bridge|tag|ending|hook|refrain|interlude|instrumental|solo|coda|vamp|turnaround|breakdown)"
const REPEAT = "(?:x\\s*\\d+|\\d+\\s*x)"
const BRACKET_HEADING = `(?:\\[[^\\[\\]]*\\]|\\(\\s*(?:${SECTION_WORD}(?:\\s*\\d+)?(?:\\s*:[^)]*|\\s*${REPEAT})?|repeat\\s+(?:the\\s+)?${SECTION_WORD}s?\\b[^)]*|${REPEAT})\\s*\\))`
const HEADING_LINE_RE = new RegExp(`^(?:${BRACKET_HEADING}(?:\\s*(?:${REPEAT}|${BRACKET_HEADING}))*\\s*:?|${REPEAT}|${SECTION_WORD}(?:\\s*\\d+)?(?:\\s*[(\\[]?${REPEAT}[)\\]]?)?\\s*:?)$`, "i")
const LEADING_HEADING_RE = new RegExp(`^\\s*${BRACKET_HEADING}\\s*:?`, "i")

// tab-site notes, matched as whole lines only so a sung line is never taken for one
const META_LINE_RE = /^(?:no\s+capo|(?:with\s+)?capo(?:\s+(?:on|at))?(?:\s*:)?\s*(?:the\s+)?\d{1,2}(?:st|nd|rd|th)?(?:\s+fret)?\s*:?|(?:artist|song|note)\s*:.*|tabbed\s+(?:from(?:\s+this\s+version)?\s*(?::.*)?|by\b.*)|listen\s+to\s+(?:it|the\s+song)\s+for\s+(?:the\s+)?timing\b.*)$/i

// blocks of `size` sung lines; a chord line always stays with the line under it
function toBlocks(lines: string[], size: number): string {
    const isChords = chordLineTest(lines)
    const stanzas: string[] = []
    let block: string[] = []
    let sung = 0
    let chords: string[] = []
    const flush = () => {
        if (block.length) stanzas.push(block.join("\n"))
        block = []
        sung = 0
    }
    const endStanza = () => {
        // chords with no words after them stay with what came before
        block.push(...chords)
        chords = []
        flush()
    }
    for (const line of lines) {
        if (!line) endStanza()
        else if (isChords(line)) chords.push(line)
        else {
            if (sung === size) flush()
            block.push(...chords, line)
            chords = []
            sung++
        }
    }
    endStanza()
    return stanzas.join("\n\n")
}

/** Infers a clean default song title from the first lyric line (skipping section headers and chord lines). */
export function inferSongTitle(lyrics: string): string {
    for (const raw of String(lyrics || "").replace(/\r\n?/g, "\n").split("\n")) {
        const line = raw.trim()
        if (!line || SECTION_HEADER_RE.test(line) || isChordLine(line)) continue
        return line.replace(/[,.;:!?]+$/, "").trim().slice(0, 80)
    }
    return ""
}

function normalizeStanza(lines: string[]): string {
    return lines
        .join(" ")
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]/gu, "")
        .replace(/\s+/g, " ")
        .trim()
}

function repeatCountFromHeader(raw: string): number {
    const cleaned = raw.replace(/^\[|\]$/g, "").replace(/:$/, "").trim()
    const m = cleaned.match(HEADER_REPEAT_RE)
    const n = m ? Number(m[1] || m[2]) : 1
    return Number.isInteger(n) && n >= 2 ? Math.min(n, 6) : 1
}

function groupFromHeader(raw: string): { label: string; globalGroup: string } {
    const cleaned = raw
        .replace(/^\[|\]$/g, "")
        .replace(/:$/, "")
        .replace(HEADER_REPEAT_RE, "")
        .trim()
    const low = cleaned.toLowerCase()
    if (low.startsWith("pre")) return { label: cleaned, globalGroup: "pre_chorus" }
    if (low.startsWith("chorus") || low.startsWith("refrain") || low.startsWith("hook")) return { label: cleaned, globalGroup: "chorus" }
    if (low.startsWith("bridge")) return { label: cleaned, globalGroup: "bridge" }
    if (low.startsWith("tag")) return { label: cleaned, globalGroup: "tag" }
    if (low.startsWith("outro") || low.startsWith("ending")) return { label: cleaned, globalGroup: "outro" }
    if (low.startsWith("intro")) return { label: cleaned, globalGroup: "intro" }
    return { label: cleaned, globalGroup: "verse" }
}

/**
 * Splits pasted or extracted lyrics into stanzas and detects repeated sections.
 * Repeated stanzas become ONE shared group (e.g. Chorus / Bridge) referenced
 * multiple times in layoutOrder so the song has no duplicate Chorus groups.
 */
export function detectRepeatedSections(rawLyrics: string): StructuredLyrics {
    const rawBlocks = String(rawLyrics || "")
        .replace(/\r\n/g, "\n")
        .split(/\n{2,}/)
        .map((b) =>
            b
                .split("\n")
                .map((l) => l.trim())
                .filter(Boolean)
        )
        .filter((b) => b.length > 0)

    type ParsedEntry = { kind: "stanza"; header: string | null; lines: string[]; key: string } | { kind: "repeat"; header: string }

    const entries: ParsedEntry[] = []
    let pendingHeader: string | null = null
    for (let i = 0; i < rawBlocks.length; i++) {
        const block = rawBlocks[i]
        // M1: Lone header block (e.g. "[Chorus]" followed by blank line or standalone repeat cue)
        if (block.length === 1 && SECTION_HEADER_RE.test(block[0])) {
            const nextBlock = rawBlocks[i + 1]
            const nextIsUnlabelledStanza = !!nextBlock && !(nextBlock.length === 1 && SECTION_HEADER_RE.test(nextBlock[0])) && !SECTION_HEADER_RE.test(nextBlock[0])
            const parsed = groupFromHeader(block[0])
            const alreadySeen = entries.some((e) => e.kind === "stanza" && e.header && (groupFromHeader(e.header).label.toLowerCase() === parsed.label.toLowerCase() || groupFromHeader(e.header).globalGroup === parsed.globalGroup))
            if (alreadySeen && !nextIsUnlabelledStanza) {
                entries.push({ kind: "repeat", header: block[0] })
            } else if (nextIsUnlabelledStanza) {
                pendingHeader = block[0]
            } else if (alreadySeen) {
                entries.push({ kind: "repeat", header: block[0] })
            }
            continue
        }

        let header: string | null = pendingHeader
        pendingHeader = null
        let lines = block
        if (block.length > 1 && SECTION_HEADER_RE.test(block[0])) {
            header = block[0]
            lines = block.slice(1)
        }
        const key = normalizeStanza(lines)
        if (!key) continue
        entries.push({ kind: "stanza", header, lines, key })
    }

    // Count occurrences of each normalized stanza
    const freq = new Map<string, number>()
    for (const e of entries) {
        if (e.kind === "stanza") freq.set(e.key, (freq.get(e.key) || 0) + 1)
    }

    const sectionIndexByKey = new Map<string, number>()
    const sections: DetectedSection[] = []
    const layoutOrder: number[] = []

    let verseNum = 0
    let repeatedUnnamed = 0

    for (const e of entries) {
        if (e.kind === "repeat") {
            const want = groupFromHeader(e.header)
            const times = repeatCountFromHeader(e.header)
            const matchIdx = sections.findIndex((s) => s.label.toLowerCase() === want.label.toLowerCase()) !== -1 ? sections.findIndex((s) => s.label.toLowerCase() === want.label.toLowerCase()) : sections.findIndex((s) => s.globalGroup === want.globalGroup)
            if (matchIdx !== -1) {
                sections[matchIdx].count += times
                for (let t = 0; t < times; t++) layoutOrder.push(matchIdx)
            }
            continue
        }

        const b = e
        const times = b.header ? repeatCountFromHeader(b.header) : 1
        const existingIdx = sectionIndexByKey.get(b.key)
        if (existingIdx !== undefined) {
            if (times > 1) sections[existingIdx].count += times - 1
            for (let t = 0; t < times; t++) layoutOrder.push(existingIdx)
            continue
        }

        const count = (freq.get(b.key) || 1) + (times - 1)
        let label: string
        let globalGroup: string

        if (b.header) {
            const parsed = groupFromHeader(b.header)
            label = parsed.label
            globalGroup = parsed.globalGroup
        } else if (count >= 2) {
            repeatedUnnamed++
            if (repeatedUnnamed === 1) {
                label = "Chorus"
                globalGroup = "chorus"
            } else {
                label = repeatedUnnamed === 2 ? "Bridge" : `Chorus ${repeatedUnnamed}`
                globalGroup = repeatedUnnamed === 2 ? "bridge" : "chorus"
            }
        } else {
            verseNum++
            label = `Verse ${verseNum}`
            globalGroup = "verse"
        }

        const idx = sections.length
        sections.push({ key: b.key, label, globalGroup, lines: b.lines, count })
        sectionIndexByKey.set(b.key, idx)
        for (let t = 0; t < times; t++) layoutOrder.push(idx)
    }

    return { sections, layoutOrder }
}

export function buildShowFromStructuredLyrics(opts: { title: string; artist?: string; lyrics: string; category?: string | null; categories?: Categories; linesPerSlide?: number; sourceUrl?: string }): { id: string; show: Show } {
    const id = uid()
    const layoutID = uid()
    let show: Show = new ShowObj(false, opts.category ?? "song", layoutID)
    const artist = (opts.artist || "").trim()
    const cleanTitle = (opts.title || "").trim() || "Untitled Song"

    show.name = checkName(cleanTitle, id)
    show.meta = { title: cleanTitle, ...(artist ? { author: artist } : {}) }
    if (artist) show = setQuickAccessMetadata(show, "author", artist) as Show
    if (opts.sourceUrl) show.origin = "youtube"

    const { sections, layoutOrder } = detectRepeatedSections(inlineChords(opts.lyrics))
    const slides: Record<string, Slide> = {}
    const sectionGroupIds: string[] = []

    for (const sec of sections) {
        const groupId = uid()
        sectionGroupIds.push(groupId)
        slides[groupId] = {
            group: sec.label,
            color: null,
            settings: {},
            notes: "",
            globalGroup: sec.globalGroup,
            items: [
                {
                    style: DEFAULT_ITEM_STYLE,
                    lines: sec.lines.map((line) => {
                        const { text, chords } = splitChords(line)
                        return { align: "", text: [{ style: "", value: text }], ...(chords.length ? { chords } : {}) }
                    })
                }
            ]
        }
    }

    show.slides = slides
    show.layouts = {
        [layoutID]: {
            name: "Default",
            notes: opts.sourceUrl ? `Reference: ${opts.sourceUrl}` : "",
            slides: layoutOrder.map((idx) => ({ id: sectionGroupIds[idx] }))
        }
    }
    show.settings.template = "default"
    if (opts.linesPerSlide) show.settings.linesPerSlide = opts.linesPerSlide

    return { id, show: prepareSongShow(show, opts.categories || {}) }
}

export interface ExistingSongVersion {
    id: string
    name: string
    author: string
    firstLine: string
}

import { normalizeTitleKey } from "./songs"
export { normalizeTitleKey }

export function findSameTitleSongs(title: string, shows: TrimmedShows, textCacheMap: Record<string, string>): ExistingSongVersion[] {
    const target = normalizeTitleKey(title)
    if (!target) return []
    const matches: ExistingSongVersion[] = []
    for (const [id, s] of Object.entries(shows || {})) {
        if (!s?.name) continue
        if (normalizeTitleKey(s.name) === target) {
            const raw = String(textCacheMap?.[id] || "").trim()
            const firstLine = raw.slice(0, 72) + (raw.length > 72 ? "…" : "")
            matches.push({
                id,
                name: s.name,
                author: String(s.quickAccess?.metadata?.author || "").trim(),
                firstLine
            })
        }
    }
    return matches
}
