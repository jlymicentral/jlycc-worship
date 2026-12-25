/** What the Go Live button does: send the previewed slide, start the selected song, or move on when it is already on screen. */
export function goLiveAction(selected: { id?: string; type?: string } | null, liveShowId: string, cleared: boolean, preview: number | null = null): "slide" | "start" | "next" {
    const song = !!selected?.id && (selected.type || "show") === "show"
    if (song && preview !== null) return "slide"
    return song && (cleared || liveShowId !== selected!.id) ? "start" : "next"
}

export const stepSlide = (index: number, delta: number, count: number) => Math.max(0, Math.min(index + delta, count - 1))
