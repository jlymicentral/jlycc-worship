export interface OnlineSongEntry {
    id: string
    name: string
    fileName: string
}

export interface OnlineSongPreviewSlide {
    group: string
    lines: string[]
}

export interface OnlineSongPreview {
    title: string
    author: string
    copyright: string
    slides: OnlineSongPreviewSlide[]
}
