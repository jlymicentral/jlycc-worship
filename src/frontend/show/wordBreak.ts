// Where to cut a long line. Pure.

/** wished: a spot picked by punctuation, or -1. Never inside a word: else the space closest to center. */
export function wordPivot(line: string, center: number, wished: number) {
    if (wished > 0 && (line[wished] === " " || line[wished - 1] === " ")) return wished
    const spaces = [...line].flatMap((char, i) => (char === " " && line.slice(0, i).trim() && line.slice(i).trim() ? [i] : []))
    return spaces.sort((a, b) => Math.abs(a - center) - Math.abs(b - center))[0] ?? line.length
}

type Placed = { pos: number }

// the chords of a line cut at pivot, moved to their place in the two trimmed halves
export function splitLineChords<T extends Placed>(line: string, pivot: number, chords: T[]): [T[], T[]] {
    const leading = (part: string) => part.length - part.trimStart().length
    const move = (list: T[], from: number) => list.map((chord) => ({ ...chord, pos: Math.max(0, chord.pos - from) }))
    return [
        move(
            chords.filter((a) => a.pos < pivot),
            leading(line)
        ),
        move(
            chords.filter((a) => a.pos >= pivot),
            pivot + leading(line.slice(pivot))
        )
    ]
}
