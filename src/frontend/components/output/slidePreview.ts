import { writable } from "svelte/store"

// slide being looked at without sending it; null while the preview panel is folded
export const previewSlide = writable<number | null>(null)
