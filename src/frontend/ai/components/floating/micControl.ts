import { writable } from "svelte/store"

export type MicState = "loading" | "inactive" | "error" | "listening" | "processing"

// the listening session lives in AiSession; the top bar button drives it through this
export const micControl = writable<{ state: MicState; toggle: () => void; panel: () => void } | null>(null)
