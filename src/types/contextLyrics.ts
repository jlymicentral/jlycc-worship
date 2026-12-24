// stage "context lyrics": which neighbours of the current slide get a dimmed line (-1 = previous, 1 = next)
export function contextLineOffsets(slideIndex: number | null, total: number): number[] {
    if (slideIndex === null || total <= 0) return [0]

    const offsets = [0]
    if (slideIndex > 0) offsets.unshift(-1)
    if (slideIndex < total - 1) offsets.push(1)
    return offsets
}
