import type { Item, LayoutRef, Slide } from "../../../types/Show"

// lyric lines of each textbox of a slide, as one output sees them
function textboxLines(items: Item[] | undefined, outputId: string) {
    return (items || [])
        .filter((item) => (item?.type || "text") === "text" && (!item.bindings?.length || item.bindings.includes(outputId)))
        .map((item) =>
            (item.lines || [])
                .map((line) =>
                    (line.text || [])
                        .map((t) => t.value || "")
                        .join("")
                        .replace(/\[_VB\]/g, " ")
                        .trim()
                )
                .filter(Boolean)
        )
        .filter((lines) => lines.length)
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
    const current = textboxLines(slides[layout[index]?.id]?.items, outputId)[0]
    if (!current) return "" // a blank or media-only slide is showing
    // "max lines" counts per textbox, so a second language never counts as more of the first
    if (shownUntil && shownUntil < current.length) return current[shownUntil]

    const next = layout.slice(index + 1).find((ref) => !ref.data?.disabled)
    return next ? textboxLines(slides[next.id]?.items, outputId)[0]?.[0] || "" : ""
}
