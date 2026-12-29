// Inherit background from previous service item when the current slide/item has no explicit background
// and does not explicitly clear the background.

export function findPreviousServiceItemBackground(
    projectShows: Array<{ id: string; type?: string }> | null | undefined,
    currentShowId: string,
    showsCache: Record<string, any> | null | undefined
): string | null {
    if (!Array.isArray(projectShows) || !currentShowId) return null
    const idx = projectShows.findIndex((item) => item?.id === currentShowId)
    if (idx <= 0) return null

    for (let i = idx - 1; i >= 0; i--) {
        const item = projectShows[i]
        if (!item?.id) continue
        if (item.type === "video" || item.type === "image") return item.id
        if (!item.type || item.type === "show") {
            const show = showsCache?.[item.id]
            if (!show) continue
            const layoutId = show.settings?.activeLayout
            const slides = show.layouts?.[layoutId]?.slides || []
            for (let s = slides.length - 1; s >= 0; s--) {
                const bgId = slides[s]?.background
                if (bgId) {
                    const mediaPath = show.media?.[bgId]?.path
                    if (mediaPath) return mediaPath
                }
                const slideBg = show.slides?.[slides[s]?.id]?.settings?.backgroundImage
                if (slideBg) return slideBg
            }
        }
    }
    return null
}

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
