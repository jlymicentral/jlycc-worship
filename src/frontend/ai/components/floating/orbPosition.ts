// Closed AI orb position, as px offsets from the window's bottom-right corner (it stays anchored there on resize).
export type OrbPos = { right: number; bottom: number }

export const ORB_POS_KEY = "mw-orb-pos"
export const ORB_SIZE = 62
const MARGIN = 8
// Default sits above the drawer's bottom-right "+ New show" button and the status bar (measured in a real render).
export const DEFAULT_ORB_POS: OrbPos = { right: 24, bottom: 100 }

export function clampOrbPos(pos: OrbPos, viewport: { width: number; height: number }, size = ORB_SIZE): OrbPos {
    const clamp = (v: number, max: number) => Math.round(Math.min(Math.max(Number.isFinite(v) ? v : MARGIN, MARGIN), Math.max(MARGIN, max - size - MARGIN)))
    return { right: clamp(pos.right, viewport.width), bottom: clamp(pos.bottom, viewport.height) }
}

type StorageLike = Pick<Storage, "getItem" | "setItem">

export function loadOrbPos(storage: StorageLike | undefined): OrbPos {
    try {
        const p = JSON.parse(storage?.getItem(ORB_POS_KEY) || "null")
        if (p && Number.isFinite(p.right) && Number.isFinite(p.bottom)) return { right: p.right, bottom: p.bottom }
    } catch {
        // corrupt value: fall back to the default
    }
    return { ...DEFAULT_ORB_POS }
}

export function saveOrbPos(storage: StorageLike | undefined, pos: OrbPos) {
    try {
        storage?.setItem(ORB_POS_KEY, JSON.stringify(pos))
    } catch {
        // storage full/blocked: position just won't persist
    }
}
