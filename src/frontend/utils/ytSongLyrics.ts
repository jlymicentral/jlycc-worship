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

const SECTION_HEADER_RE = /^\[?\s*(verse|chorus|pre-?chorus|bridge|tag|outro|intro|ending|hook|refrain)(?:\s*\d+)?\s*:?\s*\]?$/i

function normalizeStanza(lines: string[]): string {
    return lines
        .join(" ")
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]/gu, "")
        .replace(/\s+/g, " ")
        .trim()
}

function groupFromHeader(raw: string): { label: string; globalGroup: string } {
    const cleaned = raw.replace(/^\[|\]$/g, "").replace(/:$/, "").trim()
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

    type ParsedEntry =
        | { kind: "stanza"; header: string | null; lines: string[]; key: string }
        | { kind: "repeat"; header: string }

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
            const matchIdx =
                sections.findIndex((s) => s.label.toLowerCase() === want.label.toLowerCase()) !== -1
                    ? sections.findIndex((s) => s.label.toLowerCase() === want.label.toLowerCase())
                    : sections.findIndex((s) => s.globalGroup === want.globalGroup)
            if (matchIdx !== -1) {
                sections[matchIdx].count++
                layoutOrder.push(matchIdx)
            }
            continue
        }

        const b = e
        const existingIdx = sectionIndexByKey.get(b.key)
        if (existingIdx !== undefined) {
            layoutOrder.push(existingIdx)
            continue
        }

        const count = freq.get(b.key) || 1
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
        layoutOrder.push(idx)
    }

    return { sections, layoutOrder }
}

export function buildShowFromStructuredLyrics(opts: {
    title: string
    artist?: string
    lyrics: string
    category?: string | null
    categories?: Categories
    sourceUrl?: string
}): { id: string; show: Show } {
    const id = uid()
    const layoutID = uid()
    let show: Show = new ShowObj(false, opts.category ?? "song", layoutID)
    const artist = (opts.artist || "").trim()
    const cleanTitle = (opts.title || "").trim() || "Untitled Song"

    show.name = checkName(cleanTitle, id)
    show.meta = { title: cleanTitle, ...(artist ? { author: artist } : {}) }
    if (artist) show = setQuickAccessMetadata(show, "author", artist) as Show
    if (opts.sourceUrl) show.origin = "youtube"

    const { sections, layoutOrder } = detectRepeatedSections(opts.lyrics)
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
                    lines: sec.lines.map((line) => ({ align: "", text: [{ style: "", value: line }] }))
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

    return { id, show: prepareSongShow(show, opts.categories || {}) }
}

export interface ExistingSongVersion {
    id: string
    name: string
    author: string
    firstLine: string
}

export function normalizeTitleKey(title: string): string {
    return String(title || "")
        .toLowerCase()
        .replace(/\([^)]*\)/g, " ")
        .replace(/[^\p{L}\p{N}\s]/gu, "")
        .replace(/\s+/g, " ")
        .trim()
}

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
