// which input to open: the saved one, else a fallback that never replaces a saved choice (the mixer may just be unplugged)
export function pickInput(saved: string, inputs: { deviceId: string }[], resolved: string) {
    const missing = !!saved && !inputs.some((d) => d.deviceId === saved)
    return { id: resolved, save: !saved && !!resolved, missing }
}
