// Background app updates. Windows NSIS + Linux AppImage: electron-updater downloads and
// installs on quit. "Update Now" closes through the normal quit path (show saved), then
// quitAndInstall. Nothing restarts or pops up while an output is showing.
// macOS + Linux deb: GitHub "latest release" check, banner + link only.
// Every failure is swallowed (offline = silent). A failed download or sha512 check
// is never installed: electron-updater only installs a verified "update-downloaded" file.

// shortcut: updater only updates the install it runs from; second legacy installs on the same PC are left untouched.

import { app } from "electron"
import { ToMain, type UpdateStatus } from "../types/IPC/ToMain"
import { sendToMain } from "./IPC/main"
import { isNewerVersion, parseReleaseNotes, shouldAutoInstallOnQuit, updateMode, updatePromptDecision } from "./updateLogic"

const OWNER_REPO = "jlymicentral/jlycc-worship"
const FIRST_CHECK_MS = 3 * 1000 // soon after the main window is ready, so the dialog shows on app open
const INTERVAL_MS = 6 * 60 * 60 * 1000

let timers: NodeJS.Timeout[] = []
let status: UpdateStatus = { state: "idle" }
let wired: (typeof import("electron-updater"))["autoUpdater"] | null = null
let CancellationTokenCtor: (typeof import("electron-updater"))["CancellationToken"] | null = null
let enabled = false // off until the renderer sends the saved setting
let consent = false
let outputLive = false
let badgedVersion = "" // became known while live: the badge only, no dialog later either
let answeredVersion = ""
let installAfterDownload = false
let installOnExit = false
let closeForInstall: () => void = () => {}
let activeCancel: { cancel(): void } | null = null

function syncAutoUpdaterFlags() {
    const allowAuto = shouldAutoInstallOnQuit({ enabled, consent, mode: getMode(enabled) })
    if (wired) {
        wired.autoDownload = allowAuto
        wired.autoInstallOnAppQuit = allowAuto
    }
}

function promptUpdate() {
    const version = status.version || ""
    const decision = updatePromptDecision({
        updateState: status.state,
        version,
        outputLive,
        answeredThisSession: answeredVersion === version,
        badgedThisSession: badgedVersion === version
    })
    if (decision === "dialog") sendToMain(ToMain.UPDATE_OPEN_DIALOG, undefined)
    else if (decision === "badge") badgedVersion = version
}

function clearTimers() {
    for (const t of timers) {
        clearTimeout(t)
        clearInterval(t)
    }
    timers = []
}

function setStatus(s: UpdateStatus) {
    status = s
    sendToMain(ToMain.UPDATE_STATUS, s)
    promptUpdate()
}

function getMode(enabled: boolean) {
    return updateMode({
        isPackaged: app.isPackaged,
        platform: process.platform,
        enabled,
        appImage: !!process.env.APPIMAGE
    })
}

// called with the "autoUpdate" setting on load and on every toggle
export function setAutoUpdate(value: boolean) {
    enabled = value
    clearTimers()
    // turning it off also cancels an already downloaded update (no install on quit)
    syncAutoUpdaterFlags()

    if (!enabled) {
        installAfterDownload = false
        installOnExit = false
        activeCancel?.cancel()
        activeCancel = null
        setStatus({ state: "idle" })
    }
    if (getMode(enabled) === "skip") {
        console.info(`[Updater] Skipped (packaged: ${app.isPackaged}, platform: ${process.platform}, enabled: ${enabled})`)
        return
    }

    const scheduled = () => {
        // keep the "ready" banner, nothing more to do until the app is closed
        if (status.state !== "downloaded") checkForUpdates()
    }
    timers.push(setTimeout(scheduled, FIRST_CHECK_MS), setInterval(scheduled, INTERVAL_MS))
}

export function setAutoUpdateConsent(value: boolean) {
    consent = value === true
    syncAutoUpdaterFlags()
    // Switching from Automatic -> Notify only mid-download: stop the background download
    if (!consent && !installAfterDownload && activeCancel) {
        activeCancel.cancel()
        activeCancel = null
        if (status.state === "available" && status.progress !== undefined) {
            setStatus({ ...status, progress: undefined })
        }
    }
}

export function setOutputLive(live: boolean) {
    outputLive = live === true
    if (outputLive) {
        installAfterDownload = false
        installOnExit = false
        promptUpdate() // going idle again stays silent until the next launch
    }
}

// "Update now", "Later" or closing the dialog: no more prompts for this version until the next launch
export function setUpdateAnswered() {
    answeredVersion = status.version || ""
    installAfterDownload = false // "Later" also takes back an "Update Now" still downloading
}

// close = what the window's X button does, so the show is saved (or the user is asked) first
export async function installUpdateNow(close: () => void) {
    closeForInstall = close
    if (outputLive) return // non-negotiable: never restart while output/show is live
    if (getMode(enabled) !== "auto") return
    if (isDownloaded()) {
        startInstall()
        return
    }
    installAfterDownload = true
    if (status.state !== "available") await checkForUpdates()
    if (installAfterDownload && status.state === "available" && !activeCancel) {
        await startManualDownload()
    }
}

async function startManualDownload() {
    if (activeCancel || isDownloaded()) return
    const updater = await getAutoUpdater()
    const token = CancellationTokenCtor ? new CancellationTokenCtor() : undefined
    activeCancel = token ?? null
    setStatus({ ...status, state: "available", progress: status.progress ?? 0 })
    updater
        .downloadUpdate(token)
        ?.catch(() => {})
        .finally(() => {
            if (activeCancel === token) activeCancel = null
        })
}

function startInstall() {
    installOnExit = true
    closeForInstall()
}

// the user kept the app open at the quit question: a later, normal close must not install and restart
export function cancelInstallOnExit() {
    installOnExit = false
    installAfterDownload = false
}

// Update Now is closing the app: nothing else may quit it first, or electron-updater's on-quit handler
// installs silently and does not reopen the app
export const isInstallPending = () => installOnExit

// last step of exitApp: true when the installer was started (it quits the app itself)
export async function quitAndInstallIfRequested() {
    if (!installOnExit) return false
    installOnExit = false
    ;(await getAutoUpdater()).quitAndInstall(false, true)
    return true
}

function isDownloaded() {
    return status.state === "downloaded"
}

// manual "Check for updates": same rules as the timer, so "off" means no checks at all
export async function checkForUpdates() {
    const mode = getMode(enabled)
    if (mode === "skip") {
        console.info("[Updater] Skipped: updates are off, or this is not the installed app.")
        setStatus({
            state: "error",
            message: enabled ? "Updates only work in the installed app." : "Automatic updates are turned off."
        })
        return
    }
    if (isDownloaded()) {
        setStatus(status)
        return
    }

    setStatus({ state: "checking" })
    try {
        if (mode === "notify") await checkGithubRelease()
        else {
            const res = await (await getAutoUpdater()).checkForUpdates()
            const token = res?.downloadPromise ? (res.cancellationToken ?? null) : null
            activeCancel = token
            res?.downloadPromise
                ?.catch(() => {})
                .finally(() => {
                    if (activeCancel === token) activeCancel = null
                })
        }
    } catch (err) {
        console.warn("[Updater] Check failed:", err instanceof Error ? err.message : String(err))
        if (enabled && !isDownloaded()) setStatus({ state: "error", message: "Could not check for updates." })
    }
}

async function checkGithubRelease() {
    const res = await fetch(`https://api.github.com/repos/${OWNER_REPO}/releases/latest`, {
        headers: { Accept: "application/vnd.github+json" },
        signal: AbortSignal.timeout(15000)
    })
    if (!enabled) return
    if (!res.ok) throw new Error(`GitHub API ${res.status}`)
    const release: any = await res.json()
    if (!enabled) return

    if (release.draft || release.prerelease || !isNewerVersion(release.tag_name, app.getVersion())) return setStatus({ state: "idle", checkedAt: Date.now() })
    setStatus({
        state: "available",
        version: String(release.tag_name).replace(/^v/, ""),
        url: String(release.html_url || `https://github.com/${OWNER_REPO}/releases/latest`),
        notes: parseReleaseNotes(release.body),
        checkedAt: Date.now()
    })
}

async function getAutoUpdater() {
    if (wired) return wired
    // loaded lazily so dev/unpackaged runs never touch electron-updater
    const mod = await import("electron-updater")
    if (wired) return wired
    const { autoUpdater } = mod
    wired = autoUpdater
    CancellationTokenCtor = mod.CancellationToken ?? null

    const allowAuto = shouldAutoInstallOnQuit({ enabled, consent, mode: getMode(enabled) })
    autoUpdater.autoDownload = allowAuto
    autoUpdater.autoInstallOnAppQuit = allowAuto
    autoUpdater.allowPrerelease = false
    autoUpdater.logger = null

    autoUpdater.on("update-available", (info) => {
        if (!enabled) return
        setStatus({ state: "available", version: info.version, notes: parseReleaseNotes(info.releaseNotes), checkedAt: Date.now() })
    })
    autoUpdater.on("download-progress", (p) => {
        if (!enabled || isDownloaded()) return
        setStatus({ ...status, state: "available", progress: Math.max(0, Math.min(100, Math.round(p?.percent || 0))) })
    })
    autoUpdater.on("update-not-available", () => {
        if (!enabled) return
        setStatus({ state: "idle", checkedAt: Date.now() })
    })
    autoUpdater.on("update-downloaded", (info) => {
        if (!enabled) return
        const shouldInstall = installAfterDownload
        installAfterDownload = false
        setStatus({ state: "downloaded", version: info.version, notes: parseReleaseNotes(info.releaseNotes), progress: 100, checkedAt: status.checkedAt || Date.now() })
        if (shouldInstall && !outputLive) startInstall()
    })
    autoUpdater.on("error", (err) => {
        installAfterDownload = false
        console.warn("[Updater] Error:", err?.message || String(err))
        if (enabled && status.state !== "downloaded") setStatus({ state: "error", message: "Could not check for updates." })
    })

    return autoUpdater
}
