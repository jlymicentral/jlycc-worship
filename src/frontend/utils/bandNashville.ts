// Pure chord transposition, capo offset, lyrics stripping, and Nashville Number System conversion.
// Reuses chordTranspose.ts primitives so Band Mode and Musician Phone view stay consistent.

import { keyToSemitone, prefersFlatsForKey, transposeFullChord } from "./chordTranspose"

export type MusicianViewMode = "chords" | "lyrics" | "nashville"

const CHORD_BRACKET_RE = /\[([A-G][b#♭♯]?(?:maj|min|m|aug|dim|sus|add|\d|\(|\)|\/[A-G][b#♭♯]?)*)\]/g
const NASHVILLE_DEGREES = ["1", "b2", "2", "b3", "3", "4", "#4", "5", "b6", "6", "b7", "7"]
const SHARP_NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
const FLAT_NOTES = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"]

function looksLikeChord(token: string): boolean {
    if (!token || token.length > 10) return false
    const stripped = token.replace(/^[A-G][b#♭♯]?(?:maj|min|aug|dim|sus|add)/i, "")
    return !/[a-z]{4,}/i.test(stripped)
}

export function transposeKeyName(songKey: string, step: number): string {
    const semi = keyToSemitone(songKey)
    if (semi === -1) return songKey || "C"
    const minor = /m(in)?$/i.test((songKey || "").trim()) && !/maj$/i.test((songKey || "").trim())
    const nextIdx = (semi + step + 120) % 12
    const preferFlats = step < 0 || prefersFlatsForKey(songKey)
    const note = preferFlats ? FLAT_NOTES[nextIdx] : SHARP_NOTES[nextIdx]
    return minor ? `${note}m` : note
}

export function chordToNashville(chord: string, keyRoot: string): string {
    const keySemi = keyToSemitone(keyRoot)
    if (keySemi === -1) return chord

    const convertSingle = (part: string): string => {
        const m = part.match(/^([A-G][b#♭♯]?)(.*)$/)
        if (!m) return part
        const noteSemi = keyToSemitone(m[1])
        if (noteSemi === -1) return part
        const degree = NASHVILLE_DEGREES[(noteSemi - keySemi + 12) % 12]
        return degree + m[2]
    }

    if (chord.includes("/")) {
        const [main, bass] = chord.split("/")
        return `${convertSingle(main)}/${convertSingle(bass)}`
    }
    return convertSingle(chord)
}

export function formatMusicianText(text: string, options: { mode: MusicianViewMode; songKey?: string; transpose?: number; capo?: number }): string {
    const mode = options.mode || "chords"
    const transpose = Number(options.transpose || 0)
    const capo = Number(options.capo || 0)
    const netStep = transpose - capo
    const effectiveKey = transposeKeyName(options.songKey || "C", transpose)

    if (mode === "lyrics") {
        return String(text || "").replace(CHORD_BRACKET_RE, (match, token) => (looksLikeChord(token) ? "" : match))
    }

    const preferSharps = !prefersFlatsForKey(transposeKeyName(options.songKey || "C", netStep))
    return String(text || "").replace(CHORD_BRACKET_RE, (match, token) => {
        if (!looksLikeChord(token)) return match
        if (mode === "nashville") {
            const transposed = transposeFullChord(token, transpose, !prefersFlatsForKey(effectiveKey))
            return `[${chordToNashville(transposed, effectiveKey)}]`
        }
        return `[${transposeFullChord(token, netStep, preferSharps)}]`
    })
}

export function formatSlideWithChords(slide: any): string {
    if (!slide?.items) return ""
    const outLines: string[] = []
    for (const item of slide.items) {
        for (const line of item?.lines || []) {
            const rawText = (line?.text || []).map((p: any) => String(p?.value || "")).join("")
            const chords: Array<{ pos?: number; key?: string }> = Array.isArray(line?.chords) ? line.chords : []
            if (!chords.length) {
                if (rawText.trim()) outLines.push(rawText)
                continue
            }
            const sorted = [...chords]
                .filter((c) => c?.key)
                .sort((a, b) => (Number(b.pos) || 0) - (Number(a.pos) || 0))
            let merged = rawText
            for (const c of sorted) {
                const pos = Math.max(0, Math.min(merged.length, Number(c.pos) || 0))
                merged = `${merged.slice(0, pos)}[${String(c.key).trim()}]${merged.slice(pos)}`
            }
            if (merged.trim()) outLines.push(merged)
        }
    }
    return outLines.join("\n")
}

export function extractSongKey(show: any): string {
    const direct = String(show?.meta?.key || show?.quickAccess?.metadata?.key || "").trim()
    if (direct) return direct
    for (const [k, v] of Object.entries(show?.meta || {})) {
        if (k.toLowerCase() === "key" && typeof v === "string" && v.trim()) return v.trim()
    }
    return ""
}
