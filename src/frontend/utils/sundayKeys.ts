// Sunday-operation keyboard shortcuts: Alt+L (Live), Alt+B (Black), Alt+C (Clear / show again), and Alt+1-9 verse jump.
// `key` is the letter or digit of the Alt press (hotkeyOf).
// Pure decision logic so it is unit-tested and never fires while typing in any input/field.

export type SundayShortcutAction =
    | { kind: "toggle_live" }
    | { kind: "toggle_black" }
    | { kind: "toggle_clear" }
    | { kind: "jump_verse"; verse: number }
    | null

export interface SundayShortcutContext {
    key: string
    ctrlKey?: boolean
    metaKey?: boolean
    altKey?: boolean
    shiftKey?: boolean
    isTyping: boolean
    hasPopup: boolean
    mainView: string
    activePage: string
}

/** Live/clear/blackout control keys (Alt+C/L/B) must never trigger slide/group/action shortcuts, even while a popup is open. */
export function isReservedControlShortcut(ctx: Pick<SundayShortcutContext, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">): boolean {
    if (!ctx.altKey || ctx.ctrlKey || ctx.metaKey || ctx.shiftKey) return false
    const k = (ctx.key || "").toLowerCase()
    return k === "c" || k === "l" || k === "b"
}

export function resolveSundayShortcut(ctx: SundayShortcutContext): SundayShortcutAction {
    if (ctx.isTyping || ctx.hasPopup || !ctx.altKey || ctx.ctrlKey || ctx.metaKey || ctx.shiftKey) return null
    const k = ctx.key.toLowerCase()
    if (k === "l") return { kind: "toggle_live" }
    if (k === "b") return { kind: "toggle_black" }
    if (k === "c") return { kind: "toggle_clear" }
    if (/^[1-9]$/.test(ctx.key) && ctx.activePage === "show" && ctx.mainView === "scripture") {
        return { kind: "jump_verse", verse: Number(ctx.key) }
    }
    return null
}

// Digit keys 1-9 should NOT switch top-level pages when the operator is on Live Sermon or Scripture.
export function digitReservedForView(activePage: string, mainView: string): boolean {
    return activePage === "show" && (mainView === "live_sermon" || mainView === "scripture")
}
