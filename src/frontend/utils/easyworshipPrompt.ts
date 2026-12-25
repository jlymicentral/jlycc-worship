import { get } from "svelte/store"
import { Main } from "../../types/IPC/Main"
import { convertEasyWorship } from "../converters/easyworship"
import { readEwSongs } from "../converters/ewSongs"
import { requestMain, sendMain } from "../IPC/main"
import { activePopup, guideActive, shows } from "../stores"
import { waitForStore } from "./common"
import { askWhileIdle } from "./askIdle"

// "EasyWorship found: N songs. Import?" on the first launch that finds it
export async function askEasyWorship() {
    const data = await requestMain(Main.EASYWORSHIP_CHECK)
    const songs = data ? readEwSongs(data).songs : []
    if (!songs.length) return
    // all here already (imported by hand earlier): nothing to ask
    if (songs.every((song) => get(shows)[song.key])) return sendMain(Main.EASYWORSHIP_ASKED)

    // the first launch also shows the setup popup and the guide: ask after them
    await waitForStore(activePopup, (popup) => !popup, 10 * 60 * 1000)
    await waitForStore(guideActive, (active) => !active, 10 * 60 * 1000)

    const count = `${songs.length} song${songs.length === 1 ? "" : "s"}`
    const yes = await askWhileIdle(`EasyWorship found: ${count}. Import?`, { yes: "popup.import", no: "popup.not_now" })
    if (yes === null) return
    sendMain(Main.EASYWORSHIP_ASKED)
    if (yes) convertEasyWorship(data)
}
