import { writable } from "svelte/store"
import { ToMain, type UpdateStatus } from "../../types/IPC/ToMain"
import { receiveToMain } from "../IPC/main"
import { activePopup } from "../stores"

export const updateStatus = writable<UpdateStatus>({ state: "idle" })
export const updateConfirmOpen = writable<boolean>(false)

let listening = false
export function listenUpdateStatus() {
    if (listening) return
    listening = true
    receiveToMain(ToMain.UPDATE_STATUS, (s) => updateStatus.set(s))
    receiveToMain(ToMain.UPDATE_OPEN_DIALOG, () => {
        updateConfirmOpen.set(true)
        activePopup.set("alert")
    })
}
