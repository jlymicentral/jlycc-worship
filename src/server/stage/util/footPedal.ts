// Bluetooth foot pedal (AirTurn, PageFlip, Donner, etc.) HID page-turner mapping for musician phone/tablet view.
export type PedalAction = "next" | "prev" | null

export function resolvePedalAction(key: string, isTyping: boolean, repeat = false): PedalAction {
    if (isTyping || repeat) return null
    if (key === "PageDown") return "next"
    if (key === "PageUp") return "prev"
    return null
}

// Step musician-local slide page offset on Stage (:5511) without moving the audience projector.
export function stepPedalOffset(currentOffset: number, action: PedalAction, slideIndex: number, totalSlides: number): number {
    if (!action || totalSlides <= 1) return 0
    const delta = action === "next" ? 1 : -1
    const nextSlide = Math.max(0, Math.min(totalSlides - 1, slideIndex + currentOffset + delta))
    return nextSlide - slideIndex
}
