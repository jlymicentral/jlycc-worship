// The five primary tabs, mapped onto what the app already has: pages and the library drawer.
import { get } from "svelte/store"
import { activeDrawerTab, activePage, drawer, focusMode, mainView } from "../stores"

export type NavTab = "show" | "songs" | "scripture" | "media" | "stage"
const FOLDED = 40 // Drawer.svelte minHeight: only its own tab row shows

export const activeNavTab = (page: string, view: NavTab): NavTab | "" => (page === "stage" ? "stage" : page === "show" ? view : "")

export function openNavTab(tab: NavTab, fullHeight: number) {
    if (tab === "stage") return activePage.set("stage")

    focusMode.set(false)
    mainView.set(tab)
    activePage.set("show")
    const { height, stored } = get(drawer)
    if (tab === "scripture" || tab === "media") {
        activeDrawerTab.set(tab)
        drawer.set({ height: fullHeight, stored: null })
    } else drawer.set({ height: FOLDED, stored: height > FOLDED ? height : stored })
}
