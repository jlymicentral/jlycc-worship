// The AI Command chat. In memory only, and it lives here so switching tabs keeps it.
import { writable } from "svelte/store"

export interface CommandEntry {
    id: number
    from: "you" | "ai"
    text: string
}

export const MAX_ENTRIES = 100
export const commandHistory = writable<CommandEntry[]>([])
export const commandBusy = writable(false)

/** High-risk assistant steps requested via MCP: never executed from MCP alone; confirmed in the app window. */
export interface PendingMcpStep {
    id: string
    step: any
    source: string
    createdAt: number
}
export const pendingMcpSteps = writable<PendingMcpStep[]>([])

// API keys, sign-in codes and team codes do not belong in a chat on screen
export const hideSecrets = (text: string) => text.replace(/\bsk-[\w-]{8,}|\bAIza[\w-]{20,}|[\w#./+=-]{32,}|\b\d{6}\b/g, "•••")

export const MAX_ENTRY_CHARS = 20_000

let nextId = 0
export function addCommandEntry(from: CommandEntry["from"], text: string) {
    const entry = { id: ++nextId, from, text: hideSecrets(text).slice(0, MAX_ENTRY_CHARS) }
    commandHistory.update((list) => [...list, entry].slice(-MAX_ENTRIES))
}
