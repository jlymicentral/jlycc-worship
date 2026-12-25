import type { Item, LayoutRef, Slide } from "../../../types/Show"

// lyric lines of a slide, as one output sees them
export function lyricLines(items: Item[] | undefined, outputId = "") {
    return (items || [])
        .filter((item) => (item?.type || "text") === "text" && (!item.bindings?.length || item.bindings.includes(outputId)))
        .flatMap((item) => (item.lines || []).map((line) => (line.text || []).map((t) => t.value || "").join("")))
        .map((text) => text.replace(/\[_VB\]/g, " ").trim())
        .filter(Boolean)
}

interface NextLine {
    layout: LayoutRef[]
    index: number
    slides: { [key: string]: Slide }
    outputId?: string
    shownUntil?: number | null // "max lines" styles show a slide in parts
}

// the first line the viewers will read next; "" when there is nothing to show
export function pickNextLine({ layout, index, slides, outputId = "", shownUntil = null }: NextLine) {
    const current = lyricLines(slides[layout[index]?.id]?.items, outputId)
    if (!current.length) return "" // a blank or media-only slide is showing
    if (shownUntil && shownUntil < current.length) return current[shownUntil]

    const next = layout.slice(index + 1).find((ref) => !ref.data?.disabled)
    return next ? lyricLines(slides[next.id]?.items, outputId)[0] || "" : ""
}
