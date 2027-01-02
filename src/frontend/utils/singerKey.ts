import type { Item, Show, Slide } from "../../types/Show"
import { getKeySemitoneStep, prefersFlatsForKey, transposeFullChord } from "./chordTranspose"

export type SingerKeyMap = Record<string, Record<string, string>>

export interface TransposedShowPayload {
    slides: Record<string, Slide>
    key: string
    originalKey: string
    semitones: number
    hasChords: boolean
}

export interface TransposeShowOptions {
    targetKey?: string
    singer?: string
    singerKeyMap?: SingerKeyMap
    showId?: string
    /** semitones chosen for this song when no line-up or singer key is set */
    offset?: number
}

export function normalizeSingerName(singer: string): string {
    return (singer || "").trim().toLowerCase()
}

export function recallSingerKey(map: SingerKeyMap | undefined, singer: string | undefined, showId: string | undefined): string {
    if (!map || !singer || !showId) return ""
    const norm = normalizeSingerName(singer)
    if (!norm) return ""
    return map[norm]?.[showId] || ""
}

export function rememberSingerKey(map: SingerKeyMap | undefined, singer: string | undefined, showId: string | undefined, key: string | undefined): SingerKeyMap {
    const base: SingerKeyMap = map ? { ...map } : {}
    const norm = normalizeSingerName(singer || "")
    const cleanKey = (key || "").trim()
    if (!norm || !showId || !cleanKey) return base
    return {
        ...base,
        [norm]: {
            ...(base[norm] || {}),
            [showId]: cleanKey
        }
    }
}

export function itemHasChords(item: Item | null | undefined): boolean {
    return !!item?.lines?.some((line) => !!line.chords?.length)
}

export function slideHasChords(slide: Slide | null | undefined): boolean {
    return !!slide?.items?.some(itemHasChords)
}

export function showHasChords(slides: Record<string, Slide> | undefined): boolean {
    if (!slides) return false
    return Object.values(slides).some(slideHasChords)
}

export function transposeItemChords(item: Item, semitones: number, preferSharps: boolean): Item {
    if (!semitones || !itemHasChords(item)) return item
    return {
        ...item,
        lines: item.lines!.map((line) => {
            if (!line.chords?.length) return line
            return {
                ...line,
                chords: line.chords.map((chord) => ({
                    ...chord,
                    key: transposeFullChord(chord.key, semitones, preferSharps)
                }))
            }
        })
    }
}

export function transposeSlideChords(slide: Slide, semitones: number, preferSharps: boolean): Slide {
    if (!semitones || !slideHasChords(slide)) return slide
    return {
        ...slide,
        items: slide.items.map((item) => transposeItemChords(item, semitones, preferSharps))
    }
}

export function transposeShowSlides(slides: Record<string, Slide>, semitones: number, preferSharps: boolean): Record<string, Slide> {
    if (!semitones || !showHasChords(slides)) return slides
    const nextSlides: Record<string, Slide> = {}
    for (const [id, slide] of Object.entries(slides)) {
        nextSlides[id] = transposeSlideChords(slide, semitones, preferSharps)
    }
    return nextSlides
}

/**
 * Single exposed helper returning transposed slides and active sounding key.
 * Never mutates the stored show or slides. Songs without chords are returned unchanged.
 */
export function getTransposedShowPayload(show: Show | null | undefined, options: TransposeShowOptions = {}): TransposedShowPayload {
    const originalKey = (show?.meta?.key || "").trim()
    const showId = options.showId || show?.id || ""
    const recalledKey = recallSingerKey(options.singerKeyMap, options.singer, showId)
    const chosenKey = (options.targetKey || "").trim() || recalledKey
    const offset = options.offset || 0
    // a line-up or singer key wins; otherwise the key chosen for the song, which also works without a saved key
    if (!chosenKey && offset) {
        const slides = show?.slides || {}
        const hasChords = showHasChords(slides)
        const key = originalKey ? transposeFullChord(originalKey, offset, offset > 0) : ""
        if (!hasChords) return { slides, key: originalKey, originalKey, semitones: 0, hasChords }
        const sharps = key ? !prefersFlatsForKey(key) : true
        return { slides: transposeShowSlides(slides, offset, sharps), key, originalKey, semitones: offset, hasChords }
    }
    const targetKey = chosenKey || originalKey
    const slides = show?.slides || {}

    if (!showHasChords(slides)) {
        return { slides, key: targetKey, originalKey, semitones: 0, hasChords: false }
    }

    if (!originalKey || !targetKey) {
        return { slides, key: targetKey || originalKey, originalKey, semitones: 0, hasChords: true }
    }

    const semitones = getKeySemitoneStep(originalKey, targetKey)
    if (semitones === 0) {
        return { slides, key: targetKey, originalKey, semitones: 0, hasChords: true }
    }

    const preferSharps = !prefersFlatsForKey(targetKey)
    return {
        slides: transposeShowSlides(slides, semitones, preferSharps),
        key: targetKey,
        originalKey,
        semitones,
        hasChords: true
    }
}
