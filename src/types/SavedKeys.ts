// The UI never holds a saved key: it sends one of these and main swaps in the real value.
export const SAVED_TEAM_KEY = "saved:team-key"
export const SAVED_LIVE_KEY = "saved:live-key"

export interface TeamApiRequest {
    url: string
    method: string
    headers: Record<string, string>
    body?: string
}
