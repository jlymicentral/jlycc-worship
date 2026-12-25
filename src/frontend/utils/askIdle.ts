import { get } from "svelte/store"
import { activePopup, popupData } from "../stores"
import { waitForPopupData } from "./popup"
import { outputLive } from "./updateStatus"

// A yes/no question that never sits over an output: null = not answered (ask again next launch)
export async function askWhileIdle(prompt: string, labels: { yes?: string; no?: string } = {}) {
    if (get(outputLive) || get(activePopup)) return null

    let interrupted = false
    const stop = outputLive.subscribe((live) => {
        if (!live) return
        interrupted = true
        if (get(activePopup) === "confirm") activePopup.set(null)
    })

    popupData.set({ prompt, ...labels })
    const answer = waitForPopupData("confirm")
    const yes = !!(await answer)
    stop()

    if (interrupted || (yes && get(outputLive))) return null
    return yes
}
