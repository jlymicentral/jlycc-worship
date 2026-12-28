// The primary tabs + More drawer views, mapped onto what the app already has: pages and the library drawer.
import { get } from "svelte/store"
import type { DrawerTabIds } from "../../types/Tabs"
import { activeDrawerTab, activePage, drawer, drawerTabsData, focusMode, mainView } from "../stores"

export type NavTab = "show" | "songs" | "scripture" | "live_sermon" | "media" | "stage" | "more_drawer"
const FOLDED = 40 // Drawer.svelte minHeight: only its own tab row shows

export const activeNavTab = (page: string, view: NavTab): NavTab | "" => (page === "stage" ? "stage" : page === "show" ? view : "")

let lastFull = 0

export function openNavTab(tab: NavTab, fullHeight: number) {
    if (tab === "stage") return activePage.set("stage")

    focusMode.set(false)
    mainView.set(tab)
    activePage.set("show")
    const { height, stored } = get(drawer)
    // "stored" stays the height the operator chose, never the full one a tab set
    const own = height > FOLDED && height !== lastFull ? height : stored
    if (tab === "scripture" || tab === "media") {
        lastFull = fullHeight
        activeDrawerTab.set(tab)
        drawer.set({ height: fullHeight, stored: own })
    } else drawer.set({ height: FOLDED, stored: own })
}

export function openDrawerView(drawerTab: DrawerTabIds, fullHeight: number, subTab?: string) {
    focusMode.set(false)
    mainView.set("more_drawer")
    activePage.set("show")
    const { height, stored } = get(drawer)
    const own = height > FOLDED && height !== lastFull ? height : stored
    lastFull = fullHeight
    if (subTab) {
        drawerTabsData.update((a) => {
            if (!a[drawerTab]) a[drawerTab] = { enabled: true, activeSubTab: subTab }
            else a[drawerTab].activeSubTab = subTab
            return a
        })
    }
    activeDrawerTab.set(drawerTab)
    drawer.set({ height: fullHeight, stored: own })
}
