import { writable } from "svelte/store"
import { ToMain, type UpdateStatus } from "../../types/IPC/ToMain"
import { receiveToMain } from "../IPC/main"

export const updateStatus = writable<UpdateStatus>({ state: "idle" })

let listening = false
export function listenUpdateStatus() {
    if (listening) return
    listening = true
    receiveToMain(ToMain.UPDATE_STATUS, (s) => updateStatus.set(s))
}
