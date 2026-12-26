export type WebPage = "remote" | "controller" | "stage" | "team"

export interface WebRemoteStatus {
    on: boolean
    connected: boolean
    url: string
    pin: string
    phones: number
    error: string
}

export interface TeamChatMember {
    id: string
    name: string
    canControlSlides: boolean
}

export interface TeamChatRequest {
    action: "start" | "end" | "status" | "grant"
    code?: string
    port?: number
    clientId?: string
    allow?: boolean
}

export interface TeamChatStatus {
    active: boolean
    code: string
    localPort: number
    members: TeamChatMember[]
    web: WebRemoteStatus
}
