// Inherit background from previous service item when the current slide/item has no explicit background
// and does not explicitly clear the background.
export function resolveInheritedBackground(opts: {
    slideBackground: string | null
    hasClearBackgroundAction: boolean
    inheritEnabled: boolean
    previousBackgroundPath: string | null
}): { background: string | null; inherited: boolean } {
    if (opts.hasClearBackgroundAction) return { background: null, inherited: false }
    if (opts.slideBackground) return { background: opts.slideBackground, inherited: false }
    if (opts.inheritEnabled && opts.previousBackgroundPath) {
        return { background: opts.previousBackgroundPath, inherited: true }
    }
    return { background: null, inherited: false }
}
