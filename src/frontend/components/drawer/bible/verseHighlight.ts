import type { Item } from "../../../../types/Show"

export const HIGHLIGHT_STYLE = "color: #FFD400;"

// verse numbers are not words of the verse (red letter parts are)
const isWords = (part: { customType?: string }) => part.customType !== "disableTemplate"
const pieces = (value: string) => value.split(/(\s+)/).filter(Boolean)

const verseParts = (items: Item[]) => items.filter((item) => item.scriptureText).flatMap((item) => (item.lines || []).flatMap((line) => line.text || []))

export function verseWords(items: Item[]): string[] {
    return verseParts(items)
        .filter(isWords)
        .flatMap((part) => pieces(part.value || "").filter((piece) => piece.trim()))
}

/** A copy of the slide with the picked words (by position in `verseWords`) coloured. */
export function highlightWords(items: Item[], picked: number[]): Item[] {
    let index = 0
    return items.map((item) => {
        if (!item.scriptureText || !picked.length) return item
        const lines = (item.lines || []).map((line) => ({
            ...line,
            text: (line.text || []).flatMap((part) => {
                if (!isWords(part)) return [part]
                const out: (typeof part)[] = []
                pieces(part.value || "").forEach((piece) => {
                    const on = !!piece.trim() && picked.includes(index)
                    if (piece.trim()) index++
                    const style = on ? `${part.style || ""}${HIGHLIGHT_STYLE}` : part.style
                    const last = out[out.length - 1]
                    if (last && last.style === style) last.value += piece
                    else out.push({ ...part, value: piece, style })
                })
                return out
            })
        }))
        return { ...item, lines }
    })
}
