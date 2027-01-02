import type { OnlineSongEntry } from "../../../types/OnlineSong"

export type CloudSongFilter = "all" | "chords" | "missing"

/** Cloud Library song rows: search title or author, then the filter chip. missingIds = not on this computer. */
export function filterCloudSongs(songs: OnlineSongEntry[], search: string, filter: CloudSongFilter, missingIds: Set<string>): OnlineSongEntry[] {
    const q = search.trim().toLowerCase()
    return songs.filter((s) => (!q || s.name.toLowerCase().includes(q) || !!s.author?.toLowerCase().includes(q)) && (filter !== "chords" || s.chords === true) && (filter !== "missing" || missingIds.has(s.id)))
}

/** Chords cell: only a catalog true/false is shown as a check or cross; unknown is a dash, never a guess. */
export function chordsLabel(chords: boolean | undefined): { kind: "yes" | "no" | "unknown"; glyph: string; label: string } {
    if (chords === true) return { kind: "yes", glyph: "✓", label: "Has chords" }
    if (chords === false) return { kind: "no", glyph: "✗", label: "No chords" }
    return { kind: "unknown", glyph: "–", label: "Chords unknown" }
}
