import { get, writable } from "svelte/store"

export const FAIL_SAFE_FADE_DEFAULT = 600
export const FAIL_SAFE_FADE_MAX = 3000

// on/off state of the fail-safe logo, synced to the output windows
export const failSafeActive = writable(false)

export function clampFadeMs(value: unknown): number {
    const ms = Number(value)
    if (!Number.isFinite(ms)) return FAIL_SAFE_FADE_DEFAULT
    return Math.min(FAIL_SAFE_FADE_MAX, Math.max(0, Math.round(ms)))
}

// audience outputs only: stage screens keep showing their content
export function failSafeCovers(active: boolean, output?: { stageOutput?: string }): boolean {
    return active && !output?.stageOutput
}

export function toggleFailSafe() {
    failSafeActive.update((a) => !a)
}

// used for live changes and for the first data a new or reopened output window asks for
export function publishFailSafe(sendTo: (keys: string[], data: boolean) => void) {
    sendTo(["FAIL_SAFE"], get(failSafeActive))
}

// Logo button: the same cover, with the backup logo picture or the My Worship logo
export const logoActive = writable(false)
export const DEFAULT_LOGO = "./assets/my-worship-wordmark.png"

export function toggleLogo() {
    logoActive.update((a) => !a)
}

export function publishLogo(sendTo: (keys: string[], data: boolean) => void) {
    sendTo(["LOGO"], get(logoActive))
}

// Black button: a plain black layer over the audience outputs; pressing again shows the live content as it is
export const blackoutActive = writable(false)

export function toggleBlackout() {
    blackoutActive.update((a) => !a)
}

// a held or auto-repeating key would flash the covered content, so repeats are ignored
export function isHeldCoverKey(e: { key: string; repeat?: boolean }): boolean {
    return !!e.repeat && (e.key === "F6" || e.key === "F8")
}

export function publishBlackout(sendTo: (keys: string[], data: boolean) => void) {
    sendTo(["BLACKOUT"], get(blackoutActive))
}
