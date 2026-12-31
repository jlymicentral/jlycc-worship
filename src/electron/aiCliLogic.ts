// Claude Code connection state (Settings > Connection).

export type AiCliAnswer = "connected" | "declined" | "disconnected"

export interface AiCliStatus {
    found: boolean
    answer?: AiCliAnswer
}
