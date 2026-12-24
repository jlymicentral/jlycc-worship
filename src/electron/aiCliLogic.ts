// Pure decision for the "Claude Code found. Connect?" prompt, shared with its test.

export type AiCliAnswer = "connected" | "declined" | "disconnected"

export interface AiCliStatus {
    found: boolean
    answer?: AiCliAnswer
}

// asked once, and never over a live output or another popup
export function shouldAskAiCli({ found, answer, outputLive, popupOpen }: AiCliStatus & { outputLive: boolean; popupOpen: boolean }) {
    return found && !answer && !outputLive && !popupOpen
}
