import { get } from "svelte/store"
import { getFirstActiveOutput, isOutCleared, setOutput } from "../components/helpers/output"
import { OutputHelper } from "../components/helpers/OutputHelper"
import { getLayoutRef } from "../components/helpers/show"
import { startShow, updateOut } from "../components/helpers/showActions"
import { logoActive } from "../components/output/failSafe"
import { previewSlide } from "../components/output/slidePreview"
import { activeShow, outLocked, outputs, showsCache } from "../stores"
import { goLiveAction } from "./goLive"

// Single source of truth for the LIVE [L] button (Top, LiveTransport) and the L keyboard shortcut.
export function triggerGoLive() {
    if (get(outLocked)) return
    logoActive.set(false)

    const currentShow = get(activeShow)
    const currentOutputs = get(outputs)
    const preview = get(previewSlide)
    const allCleared = isOutCleared(null, currentOutputs)
    const liveShowId = getFirstActiveOutput(currentOutputs)?.out?.slide?.id || ""

    const action = goLiveAction(currentShow, liveShowId, allCleared, preview)
    if (action === "slide" && currentShow?.id && preview !== null) {
        const ref = getLayoutRef(currentShow.id)
        if (!ref[preview]) return
        updateOut("active", preview, ref)
        setOutput("slide", { id: currentShow.id, layout: get(showsCache)[currentShow.id]?.settings?.activeLayout, index: preview, line: 0 })
        return
    }
    if (action === "start" && currentShow?.id) {
        startShow(currentShow.id)
        return
    }
    OutputHelper.advanceOutputs("next")
}
