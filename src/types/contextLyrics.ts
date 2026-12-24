// stage "context lyrics": which neighbours of the current slide get a dimmed line (-1 = previous, 1 = next)
// disabledSlides: one flag per slide in the layout, disabled slides are never shown
export function contextLineOffsets(slideIndex: number | null, disabledSlides: boolean[]): number[] {
    if (slideIndex === null || !disabledSlides.length) return [0]

    const offsets = [0]
    if (disabledSlides.slice(0, slideIndex).some((disabled) => !disabled)) offsets.unshift(-1)
    if (disabledSlides.slice(slideIndex + 1).some((disabled) => !disabled)) offsets.push(1)
    return offsets
}
