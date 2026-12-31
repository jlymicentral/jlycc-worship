// "New song > Use AI". The search can only read the web (electron/utils/aiSong.ts);
// this is the single place its result is saved, and only from the operator's Approve button.
import { Main } from "../../types/IPC/Main"
import type { Show } from "../../types/Show"
import { convertText } from "../converters/txt"
import { requestMain } from "../IPC/main"

export interface SongDraft {
    name: string
    artist: string
    lyrics: string
    text: string
    source: string
    show: Show // as it would be saved, for the preview
}

const input = (draft: { name: string; text: string }) => ({ name: draft.name, text: draft.text, category: "song", noFormatting: true })

export async function findOnWeb(query: string, cancelId?: string): Promise<{ draft?: SongDraft; error?: string }> {
    const found = await requestMain(Main.AI_FIND_SONG, { query, cancelId }, undefined, 200000)
    if (!found) return { error: "Claude did not answer." }
    if ("error" in found) return { error: found.error }

    const text = `${found.artist ? `Artist=${found.artist}\n\n` : ""}${found.lyrics}\n\n${found.source}`
    const preview = convertText({ ...input({ name: found.title, text }), returnData: true }) as { show: Show }
    return { draft: { name: found.title, artist: found.artist, lyrics: found.lyrics, text, source: found.source, show: preview.show } }
}

export const approveDraft = (draft: SongDraft) => convertText(input(draft))
