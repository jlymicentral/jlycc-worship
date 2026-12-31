import { uid } from "uid"
import type { Chords, Item, Show, Slide } from "../../../../types/Show"
import { selected } from "../../../stores"
import { clone } from "../../helpers/array"
import { _show } from "../../helpers/shows"
import { keys } from "../values/chords"

// IMPORT CHORD TEXT LINES
export { isChordLine, parseChordLine } from "../../../show/chordSheet"

export function createChord(pos: number, key: string, id: string = uid(5)): Chords {
    return { id, pos, key }
}

export function addChords(item: Item, showRef, itemIndex, line = 0, pos = 0, key = keys[0]) {
    const newLines = clone(item.lines || [])
    if (!newLines[line].chords) newLines[line].chords = []
    const id = uid(5)

    // get first empty
    newLines[line]
        .chords!.sort((a, b) => a.pos - b.pos)
        .forEach((chord) => {
            if (chord.pos === pos) pos++
        })

    newLines[line].chords!.push(createChord(pos, key || keys[0], id))

    _show(showRef.showId)
        .slides([showRef.id])
        .items([itemIndex])
        .set({ key: "lines", values: [newLines] })

    selected.set({ id: "chord", data: [{ chord: { id }, index: line, slideId: showRef.id, itemIndex }] })
}

// get all chords in a textbox
export function loadChords(item: Item) {
    const chordsList: string[] = []
    if (!item) return chordsList

    item.lines?.forEach((line) => {
        line.chords?.forEach((chord) => {
            chordsList.push(chord.key)
        })
    })

    return chordsList
}

// get a list of all chords used in a slide
export function getSlideChords(slide: Slide) {
    if (!slide?.items?.length) return []
    return slide.items.reduce((value: string[], item) => [...value, ...loadChords(item)], [])
}

// get a list of unique chords used in a slide
export function getUsedChords(slide: Slide) {
    const chords = getSlideChords(slide)
    if (!chords.length) return []
    return [...new Set(chords)].sort((a, b) => a?.localeCompare(b))
}

// get a list of unique chords used in a show
export function getShowChords(show: Show | null | undefined) {
    if (!show?.slides) return []
    const chords = Object.values(show.slides).flatMap(getSlideChords)
    if (!chords.length) return []
    return [...new Set(chords)].sort((a, b) => a?.localeCompare(b))
}
