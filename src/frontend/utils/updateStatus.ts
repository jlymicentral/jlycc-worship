import { derived, get, writable } from "svelte/store"
import { isStreaming } from "../../electron/updateLogic"
import { Main } from "../../types/IPC/Main"
import { ToMain, type UpdateStatus } from "../../types/IPC/ToMain"
import { isOutCleared } from "../components/helpers/output"
import { receiveToMain, sendMain } from "../IPC/main"
import { activePopup, alertMessage, outputDisplay, outputs } from "../stores"

export const updateStatus = writable<UpdateStatus>({ state: "idle" })
export const updateConfirmOpen = writable<boolean>(false)

// an open output window counts as live even while cleared (e.g. between two songs)
export const outputLive = derived([outputs, outputDisplay], ([$outputs, $outputDisplay]) => $outputDisplay || isStreaming($outputs) || !isOutCleared(null, $outputs))

let dialogWaiting = false
function openDialog() {
    dialogWaiting = false
    alertMessage.set("")
    activePopup.set("alert")
    updateConfirmOpen.set(true)
}

let listening = false
export function listenUpdateStatus() {
    if (listening) return
    listening = true

    receiveToMain(ToMain.UPDATE_STATUS, (s) => updateStatus.set(s))
    receiveToMain(ToMain.UPDATE_OPEN_DIALOG, () => {
        if (get(updateConfirmOpen)) return
        // never replace a popup the user is working in
        if (get(activePopup)) dialogWaiting = true
        else openDialog()
    })

    outputLive.subscribe((live) => {
        if (live) {
            // unanswered dialog: close it, the updater sends a notification instead
            dialogWaiting = false
            if (get(updateConfirmOpen)) {
                updateConfirmOpen.set(false)
                activePopup.set(null)
            }
        }
        sendMain(Main.AUTO_UPDATE_LIVE, live)
    })

    activePopup.subscribe((popup) => {
        if (popup !== "alert" && get(updateConfirmOpen)) {
            // any way of closing the dialog means "Later"
            updateConfirmOpen.set(false)
            sendMain(Main.AUTO_UPDATE_ANSWERED)
        } else if (!popup && dialogWaiting) openDialog()
    })
}
