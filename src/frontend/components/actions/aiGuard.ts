// The part of the AI rule that needs to know what is on screen; the main process has already
// decided who may send what. Returns null when the command must not run.

interface Screen {
    shows: Record<string, { name?: string } | undefined>
    liveShows: string[]
    failSafe: boolean
    locked: boolean // global output lock
    lockedOutputs: string[]
}

export function aiGuard(data: any, role: "holder" | "setup", screen: Screen): any {
    // the operator wins: an AI may cover or lock the screens, never undo it
    if (data.action === "trigger_failsafe" && screen.failSafe && data.active !== true) return null
    if (data.action === "lock_output" && data.value !== true) {
        const locked = !data.outputId ? screen.locked : data.outputId === "all" ? screen.lockedOutputs.length > 0 : screen.lockedOutputs.includes(data.outputId)
        if (locked) return null
    }
    if (role === "holder") return data

    // setting up must not rewrite a song that is showing right now
    const live = new Set(screen.liveShows.map((id) => screen.shows[id]?.name))
    if (data.action === "create_show") {
        if (data.overwrite && live.has(data.name)) return null
        const { action, name, text, category, overwrite, addToProject, returnId } = data
        // without "id": it would write over any song
        return JSON.parse(JSON.stringify({ action, name, text, category, overwrite, addToProject, returnId }))
    }
    if (data.action === "create_project") return { action: data.action, name: data.name }
    if (data.action === "import_songs_from_text" && Array.isArray(data.songs)) return { ...data, songs: data.songs.filter((s: any) => !live.has(String(s?.title))) }
    return data
}
