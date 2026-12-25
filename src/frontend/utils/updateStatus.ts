import { derived, get, writable } from "svelte/store"
import { isStreaming } from "../../electron/updateLogic"
import { Main } from "../../types/IPC/Main"
import { ToMain, type UpdateStatus } from "../../types/IPC/ToMain"
import { isOutCleared } from "../components/helpers/output"
import { receiveToMain, sendMain } from "../IPC/main"
import { activePopup, outputDisplay, outputs } from "../stores"

export const updateStatus = writable<UpdateStatus>({ state: "idle" })
export const updateConfirmOpen = writable<boolean>(false)

// an open output window counts as live even while cleared (e.g. between two songs)
export const outputLive = derived([outputs, outputDisplay], ([$outputs, $outputDisplay]) => $outputDisplay || isStreaming($outputs) || !isOutCleared(null, $outputs))

// the corner notice (UpdateNotice.svelte): never a popup, the app stays usable
export const updateNotice = writable<boolean>(false)

export function dismissUpdateNotice() {
    updateNotice.set(false)
    sendMain(Main.AUTO_UPDATE_ANSWERED)
}

let listening = false
export function listenUpdateStatus() {
    if (listening) return
    listening = true

    receiveToMain(ToMain.UPDATE_STATUS, (s) => updateStatus.set(s))
    receiveToMain(ToMain.UPDATE_OPEN_DIALOG, () => updateNotice.set(true))

    outputLive.subscribe((live) => {
        if (live) {
            // nothing over the controls while live: the updater sends a notification instead
            updateNotice.set(false)
            if (get(updateConfirmOpen)) {
                updateConfirmOpen.set(false)
                activePopup.set(null)
            }
        }
        sendMain(Main.AUTO_UPDATE_LIVE, live)
    })

    activePopup.subscribe((popup) => {
        if (popup !== "alert" && get(updateConfirmOpen)) {
            // any way of closing the Alerts question means "Later"
            updateConfirmOpen.set(false)
            updateNotice.set(false)
            sendMain(Main.AUTO_UPDATE_ANSWERED)
        }
    })
}
