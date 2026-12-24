export interface DisplayInfo {
    id: number | string
    internal?: boolean
    primary?: boolean // the main display: on Windows this is the operator's own screen
    bounds: { x: number; y: number; width: number; height: number }
}

// the screen a church wants for the audience: never the laptop panel and never the primary display, left to right
export function pickExternalDisplay<T extends DisplayInfo>(displays: T[]): T | null {
    // without a primary flag, the display at 0,0 is the primary one
    const hasPrimaryFlag = displays.some((d) => d.primary !== undefined)
    const isPrimary = (d: T) => (hasPrimaryFlag ? !!d.primary : d.bounds.x === 0 && d.bounds.y === 0)
    const external = displays.filter((d) => !d.internal && !isPrimary(d)).sort((a, b) => a.bounds.x - b.bounds.x)
    return external[0] || null
}
