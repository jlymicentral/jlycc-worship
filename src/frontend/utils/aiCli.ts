import { get } from "svelte/store"
import { shouldAskAiCli } from "../../electron/aiCliLogic"
import { Main } from "../../types/IPC/Main"
import { requestMain, sendMain } from "../IPC/main"
import { activePopup, ports, serverData } from "../stores"
import { confirmCustom } from "./popup"
import { newToast } from "./common"
import { outputLive } from "./updateStatus"

export function generateApiPassword(): string {
    const bytes = new Uint8Array(18)
    crypto.getRandomValues(bytes)
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")
}

function setApi(enabled: boolean, patch: Record<string, any> = {}) {
    serverData.update((a) => ({ ...a, companion: { ...a.companion, ...patch, enabled } }))
    sendMain(Main.SERVER_DATA, get(serverData))
    const companion: any = get(serverData).companion
    if (enabled) sendMain(Main.WEBSOCKET_START, { port: Number(get(ports).companion) || 5505, password: companion.password, allowLan: companion.allowLan === true })
    else sendMain(Main.WEBSOCKET_STOP)
}

export async function connectAiCli() {
    const companion: any = get(serverData)?.companion || {}
    const wasOff = companion.enabled !== true
    // an API that is already on stays exactly as it is, so other controllers keep working
    if (wasOff) setApi(true, { password: String(companion.password || "").trim() || generateApiPassword(), allowLan: false })

    const url = `http://127.0.0.1:${(Number(get(ports).companion) || 5505) + 1}`
    const key = String((get(serverData).companion as any)?.password || "").trim()
    const ok = await requestMain(Main.AI_CLI_CONNECT, { url, key, apiWasOff: wasOff })
    if (!ok && wasOff) setApi(false)
    newToast(ok ? "Claude Code connected. Start a new Claude Code session to use it." : "Could not connect Claude Code.")
    return !!ok
}

export async function disconnectAiCli() {
    const result = await requestMain(Main.AI_CLI_DISCONNECT)
    if (!result?.ok) return newToast("Could not disconnect Claude Code.")
    if (result.apiWasOff) setApi(false)
    newToast("Claude Code disconnected.")
}

export async function askAiCli() {
    const status = await requestMain(Main.AI_CLI_STATUS)
    if (!status || !shouldAskAiCli({ ...status, outputLive: get(outputLive), popupOpen: !!get(activePopup) })) return

    // an output that opens takes the question away; it stays unanswered until the next launch
    let interrupted = false
    const stop = outputLive.subscribe((live) => {
        if (!live) return
        interrupted = true
        if (get(activePopup) === "confirm") activePopup.set(null)
    })
    const yes = await confirmCustom("Claude Code found. Connect?<br><br><small>Turns on the My Worship API on this computer only, with a key. You can disconnect in Settings > Connection.</small>")
    stop()

    if (yes && !get(outputLive)) await connectAiCli()
    else if (!interrupted) sendMain(Main.AI_CLI_DECLINE)
}
