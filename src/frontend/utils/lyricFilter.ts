import { get } from "svelte/store"
import type { LyricSearchResult } from "../../types/Main"
import { special } from "../stores"

// encoded using btoa()
const blockedWords = ["ZnVjaw==", "Yml0Y2g=", "bmlnZ2E="]
const blockedArtists = ["R2hvc3Q=", "R2VuZXNpcw==", "QUMvREM=", "RGlzdHVyYmVk", "Qm9iIFJpdmVycw==", "Q2FyeSBBbm4gSGVhcnN0"]

export function filterBadArtists(data: LyricSearchResult[]) {
    const blocked = [...blockedArtists.map((a) => atob(a)), ...(get(special).blockedArtists || [])]
    return data.filter((a) => !blocked.includes(a.artist))
}

export const hasBadWords = (lyrics: string) => blockedWords.some((word) => lyrics.includes(atob(word)))
