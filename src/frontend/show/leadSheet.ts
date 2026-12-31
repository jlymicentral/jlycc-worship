// One song as a band reads it: header, order, sections, chords above words. Made from the same record the projector uses.
import { formatMusicianText, formatSlideWithChords, transposeKeyName } from "../utils/bandNashville"
import { splitChords } from "./chordSheet"
import { sheetKind } from "./sheetKind"
import type { Show } from "../../types/Show"

export function effectiveSheetTranspose(sheetMusic: Show["sheetMusic"], transpose = 0): number {
    return (sheetMusic?.transpose || 0) + transpose
}

export function applyKeepKeyToSheetMusic(sheetMusic: Show["sheetMusic"], transpose: number): Show["sheetMusic"] {
    if (!sheetMusic?.path || !transpose) return sheetMusic
    if (!["abc", "musicxml"].includes(sheetKind(sheetMusic.path))) return sheetMusic
    return { ...sheetMusic, transpose: effectiveSheetTranspose(sheetMusic, transpose) }
}

export interface LeadSheet {
    title: string
    author: string
    key: string
    tempo: string
    time: string
    ccli: string
    order: string[] // "Chorus ×2" for one that comes twice in a row
    sections: { name: string; lines: string[] }[] // lines carry [C] chords
}

export function leadSheet(show: Show, transpose = 0): LeadSheet {
    const meta: { [key: string]: string | undefined } = show.meta || {}
    const key = (meta.key || "").trim()
    const layout = show.layouts?.[show.settings?.activeLayout] || Object.values(show.layouts || {})[0]

    const sections: LeadSheet["sections"] = []
    const order: { name: string; times: number }[] = []
    const seen = new Map<string, string>()
    for (const { id } of layout?.slides || []) {
        const slide = show.slides?.[id]
        if (!slide) continue
        let name = seen.get(id)
        if (name === undefined) {
            const lines = [id, ...(slide.children || [])].flatMap((a) => formatSlideWithChords(show.slides[a]).split("\n")).filter(Boolean)
            const group = (slide.group || "").trim() || "Part"
            const before = sections.filter((a) => a.name === group || a.name.startsWith(`${group} (`)).length
            name = before ? `${group} (${before + 1})` : group
            seen.set(id, name)
            sections.push({ name, lines: transpose ? lines.map((a) => formatMusicianText(a, { mode: "chords", songKey: key || "C", transpose })) : lines })
        }
        const last = order.at(-1)
        if (last?.name === name) last.times++
        else order.push({ name, times: 1 })
    }

    return {
        title: show.name || meta.title || "",
        author: (meta.author || meta.artist || "").trim(),
        key: transpose && key ? transposeKeyName(key, transpose) : key,
        tempo: (meta.BPM || "").trim(),
        time: (meta.time || "").trim(),
        ccli: (meta.CCLI || "").trim(),
        order: order.map((a) => (a.times > 1 ? `${a.name} ×${a.times}` : a.name)),
        sections
    }
}

/** A line cut at its chords, so each chord can sit above its syllable in any font. */
export function chordColumns(line: string) {
    const { text, chords } = splitChords(line, { keepUnknownAsChords: true })
    const columns = chords.map((chord, i) => ({ chord: chord.key, text: text.slice(chord.pos, chords[i + 1]?.pos) }))
    if (!chords.length || chords[0].pos > 0) columns.unshift({ chord: "", text: text.slice(0, chords[0]?.pos) })
    return columns
}

const escape = (text: string) => text.replace(/[&<>"']/g, (a) => `&#${a.charCodeAt(0)};`)

export function leadSheetHtml(sheet: LeadSheet) {
    const facts = [sheet.key && `Key ${sheet.key}`, sheet.tempo && `${sheet.tempo} BPM`, sheet.time, sheet.ccli && `CCLI ${sheet.ccli}`].filter(Boolean).join(" · ")
    const line = (text: string) => {
        const columns = chordColumns(text)
        const chorded = columns.some((a) => a.chord)
        return `<div class="ls-line">${columns.map((a) => `<span class="ls-seg">${chorded ? `<b class="ls-chord">${escape(a.chord) || " "}</b>` : ""}<span>${escape(a.text) || " "}</span></span>`).join("")}</div>`
    }
    return `<article class="ls"><header><h1>${escape(sheet.title)}</h1>${sheet.author ? `<p>${escape(sheet.author)}</p>` : ""}${facts ? `<p class="ls-facts">${escape(facts)}</p>` : ""}${sheet.order.length > 1 ? `<p class="ls-order">${escape(sheet.order.join("  ·  "))}</p>` : ""}</header>${sheet.sections.map((a) => `<section><h2>${escape(a.name)}</h2>${a.lines.map(line).join("")}</section>`).join("")}</article>`
}

export const LEAD_SHEET_CSS = `.ls{font:16px/1.35 Arial,Helvetica,sans-serif;background:#fff;color:#111;padding:24px}
.ls h1{font-size:24px;margin:0;color:#111}.ls p{margin:2px 0}.ls .ls-facts{font-weight:bold}.ls .ls-order{font-size:13px;color:#444}
.ls h2{font-size:14px;text-transform:uppercase;letter-spacing:.05em;margin:16px 0 4px;border-bottom:1px solid #bbb;color:#111}
.ls h2,.ls-line{break-inside:avoid}.ls h2{break-after:avoid}
.ls-line{display:flex;flex-wrap:wrap;align-items:flex-end}.ls-seg{display:inline-flex;flex-direction:column;white-space:pre}
.ls-chord{color:#0b4fb3;padding-right:.5em;min-height:1.35em}`
