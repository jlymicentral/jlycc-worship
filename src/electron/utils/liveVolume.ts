// While an output is showing, the computer's sound may reach the PA: page audio then starts low.
import type { WebContents } from "electron"

export const LIVE_VOLUME = 15
const LIVE_CHECK_MS = 500

// each player is lowered once, so the operator can raise it again
const script = `(() => {
    const players = [...document.querySelectorAll("audio, video")]
    players.filter((a) => !a.dataset.mwLow).forEach((a) => { a.volume = ${LIVE_VOLUME / 100}; a.dataset.mwLow = "1" })
    return players.length
})()`

// stays muted when no player can be reached to lower it
async function lower(contents: WebContents) {
    if (contents.isDestroyed()) return
    contents.setAudioMuted(true)
    let found = 0
    for (const frame of contents.mainFrame.framesInSubtree) found += Number(await frame.executeJavaScript(script).catch(() => 0)) || 0
    if (found && !contents.isDestroyed()) contents.setAudioMuted(false)
}

// returns the function that stops watching
export function keepLowWhileLive(contents: WebContents, isLive: () => boolean) {
    let live = isLive()
    contents.on("media-started-playing", () => (isLive() ? void lower(contents) : contents.setAudioMuted(false)))
    const watch = setInterval(() => {
        const now = isLive()
        if (now && !live) void lower(contents)
        live = now
    }, LIVE_CHECK_MS)
    return () => clearInterval(watch)
}
