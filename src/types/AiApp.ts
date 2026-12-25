export interface AiApp {
    name: string
    enabled: boolean
    control: boolean // may change what is on the screens
    lastSeen: number
}

export type AiSongResult = { title: string; artist: string; lyrics: string; source: string } | { error: string }
