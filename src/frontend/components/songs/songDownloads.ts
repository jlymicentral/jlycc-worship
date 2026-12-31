// Tells a downloaded song that is still as it arrived from one the user changed.
// A download stores this fingerprint in quickAccess.downloaded.

/** Name, details, words, slide order and backgrounds: whatever an edit would change. */
export function fingerprint(show: any): string {
    const text = JSON.stringify([show.name, show.meta, show.slides, show.layouts, show.media])
    let hash = 5381
    for (let i = 0; i < text.length; i++) hash = (Math.imul(hash, 33) ^ text.charCodeAt(i)) >>> 0
    return `${text.length}:${hash}`
}

/** Songs added before the mark existed count only when they equal the song in a pack. */
export function isUntouched(show: any, originals: any[] = []): boolean {
    const now = fingerprint(show)
    const mark = show.quickAccess?.downloaded
    return mark ? mark === now : originals.some((a) => fingerprint(a) === now)
}
