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

    popupData.set({ prompt, ...labels, explicitNo: true })
    const answer = waitForPopupData("confirm")
    const yes = await answer // undefined = dismissed or replaced by another popup
    stop()

    if (interrupted || yes === undefined || (yes && get(outputLive))) return null
    return !!yes
}
