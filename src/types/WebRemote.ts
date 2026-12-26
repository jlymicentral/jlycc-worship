export type WebPage = "remote" | "controller" | "stage"

export interface WebRemoteStatus {
    on: boolean
    connected: boolean
    url: string
    pin: string
    phones: number
    error: string
}
