// Bluetooth foot pedal (AirTurn, PageFlip, Donner, etc.) HID page-turner mapping for musician phone/tablet view.
export type PedalAction = "next" | "prev" | null

export function resolvePedalAction(key: string, isTyping: boolean, repeat = false): PedalAction {
    if (isTyping || repeat) return null
    if (key === "PageDown") return "next"
    if (key === "PageUp") return "prev"
    return null
}

export function applyPedalScroll(target: { scrollBy?: (opts: { top: number; behavior: ScrollBehavior }) => void; clientHeight?: number } | null, action: PedalAction): number {
    if (!target || !action) return 0
    const step = Math.max(120, Math.round((target.clientHeight || 600) * 0.8))
    const delta = action === "next" ? step : -step
    target.scrollBy?.({ top: delta, behavior: "smooth" })
    return delta
}
