// Is the speech model on disk? Kept out of autopilot.ts, which must not talk to the main process.
import { writable } from "svelte/store"
import { Main } from "../../../../types/IPC/Main"
import { resolveSttEngine } from "../../../ai/stt/stt"
import { requestMain } from "../../../IPC/main"

// null = not known yet
export const speechModel = writable<{ ready: boolean | null; update: boolean }>({ ready: null, update: false })

export async function checkSpeechModel() {
    const engine = resolveSttEngine()
    const status = await requestMain(Main.AI_GET_STATUS, { engineId: engine }).catch(() => null)
    speechModel.set({ ready: status ? !!status[engine]?.ready : null, update: !!status?.[engine]?.updateAvailable })
}
