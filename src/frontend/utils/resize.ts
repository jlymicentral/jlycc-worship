// Shared pure helpers for resizable pane dividers: clamping, 1366x728 viewport safety, and keyboard stepping.

export interface ResizeBounds {
    min: number
    max: number
    defaultValue: number
}

export const RESIZE_DEFAULTS = {
    scheduleRail: { min: 180, max: 420, defaultValue: 248 },
    previewSplit: { min: 30, max: 70, defaultValue: 50 }, // percent
    libraryRow: { min: 160, max: 480, defaultValue: 290 },
    teamDrawer: { min: 260, max: 560, defaultValue: 340 },
    sermonRight: { min: 280, max: 560, defaultValue: 370 },
    sermonTeam: { min: 150, max: 460, defaultValue: 260 },
    chordBookList: { min: 160, max: 420, defaultValue: 240 }
} as const

export type ResizePaneId = keyof typeof RESIZE_DEFAULTS

/** Viewport-safe bounds so primary buttons stay on screen even at 1366x728. */
export function safeBoundsFor(id: ResizePaneId, viewport: { width: number; height: number }): ResizeBounds {
    const base = RESIZE_DEFAULTS[id]
    const w = Math.max(640, Number(viewport?.width) || 1366)
    const h = Math.max(480, Number(viewport?.height) || 728)
    let max: number = base.max
    if (id === "scheduleRail") max = Math.min(base.max, Math.max(base.min, w - 1020))
    else if (id === "libraryRow") max = Math.min(base.max, Math.max(base.min, h - 300))
    else if (id === "teamDrawer") max = Math.min(base.max, Math.max(base.min, w - 980))
    else if (id === "sermonRight") max = Math.min(base.max, Math.max(base.min, w - 520))
    else if (id === "sermonTeam") max = Math.min(base.max, Math.max(base.min, h - 280))
    else if (id === "chordBookList") max = Math.min(base.max, Math.max(base.min, Math.min(1000, w - 80) - 420))
    return { min: base.min, max, defaultValue: Math.min(max, Math.max(base.min, base.defaultValue)) }
}

/** Clamps a size into [min, max] with optional gentle snap to defaultValue. */
export function clampResize(value: number, bounds: ResizeBounds, snap = 0): number {
    const min = Math.min(bounds.min, bounds.max)
    const max = Math.max(bounds.min, bounds.max)
    if (!Number.isFinite(value)) return Math.min(max, Math.max(min, bounds.defaultValue))
    const clamped = Math.min(max, Math.max(min, Math.round(value)))
    if (snap > 0 && Math.abs(clamped - bounds.defaultValue) <= snap) return Math.min(max, Math.max(min, bounds.defaultValue))
    return clamped
}

/** Keyboard handler for a separator: Arrow keys step size, Home/0 resets to default. Returns null for unhandled keys. */
export function stepResizeKey(
    key: string,
    current: number,
    opts: { orientation: "vertical" | "horizontal"; invert?: boolean; bounds: ResizeBounds; step?: number; shiftKey?: boolean }
): number | null {
    const step = (opts.step ?? 16) * (opts.shiftKey ? 2.5 : 1)
    const dir = opts.invert ? -1 : 1
    if (key === "Home" || key === "0") return clampResize(opts.bounds.defaultValue, opts.bounds)
    if (opts.orientation === "vertical") {
        if (key === "ArrowRight") return clampResize(current + step * dir, opts.bounds)
        if (key === "ArrowLeft") return clampResize(current - step * dir, opts.bounds)
    } else {
        if (key === "ArrowDown") return clampResize(current + step * dir, opts.bounds)
        if (key === "ArrowUp") return clampResize(current - step * dir, opts.bounds)
    }
    return null
}
