export interface DisplayInfo {
    id: number | string
    internal?: boolean
    bounds: { x: number; y: number; width: number; height: number }
}

// the screen a church wants for the audience: first one that is not the laptop's own panel, left to right
export function pickExternalDisplay<T extends DisplayInfo>(displays: T[]): T | null {
    const external = displays.filter((d) => !d.internal).sort((a, b) => a.bounds.x - b.bounds.x)
    return external[0] || null
}
