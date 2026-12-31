import { get } from "svelte/store"
import { categories } from "../../stores"
import { prepareSongShow } from "../../show/twoLines"
import type { Show, Slide } from "../../../types/Show"
import { history } from "../helpers/history"

/** The slides a song will have once saved, in play order. */
export function previewSlides(show: Show): Slide[] {
    const saved = prepareSongShow(show, get(categories))
    const refs = Object.values(saved.layouts)[0]?.slides || []
    return refs.flatMap((ref) => [ref.id, ...(saved.slides[ref.id]?.children || [])]).map((id) => saved.slides[id])
}

/** Puts the chosen theme on a new song; none chosen keeps the built-in song theme. */
export function applySongTheme(showId: string, templateId: string | undefined) {
    if (!templateId) return
    history({ id: "TEMPLATE", newData: { id: templateId, data: { createItems: true } }, location: { page: "none", override: "show#" + showId } })
}
