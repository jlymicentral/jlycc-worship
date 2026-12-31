import { app, ipcMain, powerSaveBlocker } from "electron"
import { mainWindow, powerSaveBlockerId, resetMainWindow } from ".."
import { Main } from "../../types/IPC/Main"
import { ToMain } from "../../types/IPC/ToMain"
import { sendMain, sendToMain } from "../IPC/main"
import { isSaveRunning } from "../data/save"
import { StreamReceiverHost } from "../capture/StreamReceiverHost"
import { NdiReceiver } from "../ndi/NdiReceiver"
import { OutputHelper } from "../output/OutputHelper"
import { RtmpStreamer } from "../streaming/RtmpStreamer"
import { stopApiListener } from "./api"
import { stopMidi } from "./midi"
import { SpeechToText } from "../ai/stt/SpeechToTextManager"
import { unsetPlayingAudio } from "../audio/nowPlaying"
import { quitAndInstallIfRequested } from "../updater"

export let dialogClose = false // is unsaved
export function callClose(e: Electron.Event) {
    if (dialogClose) return
    e.preventDefault()

    sendMain(Main.CLOSE, false)
    void quitIfUnresponsive()
}

export function saveAndClose() {
    sendMain(Main.CLOSE, true)
    void quitIfUnresponsive()
}

// the window does the saving and then asks to close. A hung one never will, so it is pinged; a window
// that answers is left alone, however long the user takes with the unsaved-changes question
const PING_MS = 10_000
let pinging = false
async function quitIfUnresponsive() {
    if (pinging) return
    pinging = true
    try {
        while (!(await windowAnswers())) {
            // never cut off a write
            if (!isSaveRunning()) {
                console.warn("The window is not responding, closing without it")
                setTimeout(() => app.exit(), 5000)
                await exitApp().catch((err) => console.error("Failed closing app:", err))
                return
            }
            await new Promise((resolve) => setTimeout(resolve, 500))
        }
    } finally {
        pinging = false
    }
}

function windowAnswers() {
    if (!mainWindow || mainWindow.isDestroyed()) return Promise.resolve(false)
    const contents = mainWindow.webContents
    let timer: NodeJS.Timeout
    const late = new Promise<boolean>((resolve) => (timer = setTimeout(() => resolve(false), PING_MS)))
    const ping = contents.executeJavaScript("true").then(
        () => true,
        () => false
    )
    return Promise.race([ping, late]).finally(() => clearTimeout(timer))
}

let isExiting = false
export async function exitApp() {
    if (isExiting) return
    isExiting = true

    console.info("Closing app!")

    dialogClose = false

    SpeechToText.stop()

    RtmpStreamer.stopAll()
    await OutputHelper.Lifecycle.closeAllOutputs()
    NdiReceiver.stopReceiversNDI()
    StreamReceiverHost.stop()

    unsetPlayingAudio()

    require("../webRemote").stopWebRemote()
    require("../servers").closeServers()
    stopApiListener()

    stopMidi()

    // relaunch does not work very well as it launched new processes
    // if (!isProd) {
    //     console.log("Dev mode active - Relaunching...")
    //     app.relaunch()
    // } else {
    // this has to be called to actually remove the process!
    // https://stackoverflow.com/a/43520274
    mainWindow?.removeAllListeners("close")
    ipcMain.removeAllListeners()
    // }

    resetMainWindow()

    if (powerSaveBlockerId !== null) {
        powerSaveBlocker.stop(powerSaveBlockerId)
    }

    try {
        if (!(await quitAndInstallIfRequested().catch(() => false))) app.quit()

        // shouldn't need to use exit!
        setTimeout(() => {
            app.exit()
        }, 1200)
    } catch (err) {
        console.error("Failed closing app:", err)
        isExiting = false
    }
}

export function closeMain() {
    dialogClose = true
    mainWindow?.close()
}

// not in use currently - was used when custom data location changed previously
export function forceCloseApp() {
    sendToMain(ToMain.ALERT, "actions.closing")
    // let user read message and action finish
    setTimeout(exitApp, 2000)
}
