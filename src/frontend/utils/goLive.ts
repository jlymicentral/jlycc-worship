/** What the Go Live button does: start the selected song, or move on when it is already on screen. */
export function goLiveAction(selected: { id?: string; type?: string } | null, liveShowId: string, cleared: boolean): "start" | "next" {
    const song = !!selected?.id && (selected.type || "show") === "show"
    return song && (cleared || liveShowId !== selected!.id) ? "start" : "next"
}
