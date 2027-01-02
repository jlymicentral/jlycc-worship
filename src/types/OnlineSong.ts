export interface OnlineSongEntry {
    id: string
    name: string
    fileName: string
    // set for songs listed from a song pack
    pack?: string
    entry?: string
    // from the folder's catalog.json; chords undefined = unknown
    author?: string
    chords?: boolean
}

export interface OnlineSongPreviewSlide {
    group: string
    lines: string[]
    // per line: chord names over their letter (monospace), "" = none
    chords?: string[]
}

export interface OnlineSongPreview {
    title: string
    author: string
    copyright: string
    slides: OnlineSongPreviewSlide[]
}

export interface SongPackResult {
    songs?: OnlineSongEntry[]
    // packs opened by this request
    opened?: number
    error?: string
}
