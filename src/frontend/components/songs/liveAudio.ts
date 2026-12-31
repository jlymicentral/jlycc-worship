// The song's reference audio: a plain <audio> in the app window, never part of an output or the audio mixer.
import { Main } from "../../../types/IPC/Main"
import { requestMain } from "../../IPC/main"

export const LIVE_VOLUME = 0.15
const CHECK_MS = 500

type Player = { volume: number; pause(): void }

// starts low while an output is showing and lowers once when it becomes live, so the operator can raise it
export function liveAudio(player: Player, isLive: () => Promise<boolean> = async () => !!(await requestMain(Main.IS_LIVE))) {
    let live = false
    let stopped = false
    const check = async () => {
        const now = await isLive()
        if (stopped) return
        if (now && !live) player.volume = LIVE_VOLUME
        live = now
    }
    void check()
    const watch = setInterval(check, CHECK_MS)

    return () => {
        stopped = true
        clearInterval(watch)
        player.pause()
    }
}
