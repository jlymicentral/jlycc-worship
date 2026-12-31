// A click on a song's name shows its whole lyrics. Nothing here touches the output.
import { get } from "svelte/store"
import type { Show } from "../../../types/Show"
import { activePopup, popupData, shows } from "../../stores"

// long enough for the second click of a double-click, which presents the song as before
const DOUBLE_CLICK_MS = 300
let pending: ReturnType<typeof setTimeout> | undefined

export function cancelNameClick() {
    clearTimeout(pending)
}

export function songNameClicked(id: string) {
    cancelNameClick()
    pending = setTimeout(() => {
        if (get(activePopup)) return
        popupData.set({ id, name: get(shows)[id]?.name || "" })
        activePopup.set("song_lyrics")
    }, DOUBLE_CLICK_MS)
}

type Chord = { pos: number; key: string }
export type LyricLine = { text: string; chords: Chord[] }
export type LyricSlide = { group: string; lines: LyricLine[] }

// every slide of the given layout order, so a repeated chorus shows where it is sung
export function songLyrics(show: Show, layout: { id: string }[]): LyricSlide[] {
    return layout.map(({ id }) => {
        const slide = show.slides?.[id]
        const lines = (slide?.items || []).flatMap((item) => (item.lines || []).map((line) => ({ text: (line.text || []).map((a) => a.value).join(""), chords: (line.chords || []) as Chord[] })))
        return { group: slide?.group || "", lines: lines.filter((a) => a.text.trim() || a.chords.length) }
    })
}

// a line as words of (chord, text) pieces: a chord stays over its letter and lines only wrap between words
export function chordWords(text: string, chords: Chord[] = []) {
    const sorted = [...chords].sort((a, b) => a.pos - b.pos)
    const words = text.match(/\S+\s*|\s+/g) || [""]
    let start = 0
    return words.map((word, i) => {
        const end = start + word.length
        const last = i === words.length - 1
        const here = sorted.filter((c) => c.pos >= start && (c.pos < end || last)).map((c) => ({ key: c.key, at: Math.min(c.pos - start, word.length) }))
        const cuts = [...new Set([0, ...here.map((c) => c.at)])]
        start = end
        return cuts.map((cut, j) => ({ chord: here.filter((c) => c.at === cut).map((c) => c.key).join(" "), text: word.slice(cut, cuts[j + 1]) }))
    })
}
