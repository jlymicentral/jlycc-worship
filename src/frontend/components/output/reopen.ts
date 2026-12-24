import { get } from "svelte/store"
import { outputs, outputState } from "../../stores"
import { restartOutputs } from "../../utils/updateSettings"
import { toggleOutputs } from "../helpers/output"

// close and open the display windows again, showing the ones that were showing.
// Capture-only outputs (NDI, stream) are left alone so they are not interrupted.
export function reopenOutputs() {
    const ids = Object.entries(get(outputs))
        .filter(([, o]) => o.enabled && !o.invisible)
        .map(([id]) => id)
    const showing = get(outputState)
        .filter((a) => a.active === true && ids.includes(a.id))
        .map((a) => a.id)

    ids.forEach((id) => restartOutputs(id))
    // the new windows start hidden; same delay as app startup
    if (showing.length) setTimeout(() => toggleOutputs(showing, { state: true }), 1200)
}
