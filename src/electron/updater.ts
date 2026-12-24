// Background app updates. Windows NSIS + Linux AppImage: electron-updater downloads and
// installs on quit (never quitAndInstall, so a live show is never interrupted).
// macOS + Linux deb: GitHub "latest release" check, banner + link only.
// Every failure is swallowed (offline = silent). A failed download or sha512 check
// is never installed: electron-updater only installs a verified "update-downloaded" file.

import { app } from "electron"
import { ToMain, type UpdateStatus } from "../types/IPC/ToMain"
import { sendToMain } from "./IPC/main"
import { isNewerVersion, parseReleaseNotes, updateMode } from "./updateLogic"

const OWNER_REPO = "jlymicentral/jlycc-worship"
const FIRST_CHECK_MS = 20 * 1000
const INTERVAL_MS = 6 * 60 * 60 * 1000

let timers: NodeJS.Timeout[] = []
let status: UpdateStatus = { state: "idle" }
let updaterWired = false
let enabled = false // off until the renderer sends the saved setting
let activeCancel: { cancel(): void } | null = null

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
    if (updaterWired) import("electron-updater").then(({ autoUpdater }) => (autoUpdater.autoInstallOnAppQuit = enabled)).catch(() => {})

    if (!enabled) {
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
            const token = res?.cancellationToken ?? null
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

    if (release.draft || release.prerelease || !isNewerVersion(release.tag_name, app.getVersion())) return setStatus({ state: "idle" })
    setStatus({
        state: "available",
        version: String(release.tag_name).replace(/^v/, ""),
        url: String(release.html_url || `https://github.com/${OWNER_REPO}/releases/latest`),
        notes: parseReleaseNotes(release.body)
    })
}

async function getAutoUpdater() {
    // loaded lazily so dev/unpackaged runs never touch electron-updater
    const { autoUpdater } = await import("electron-updater")
    if (updaterWired) return autoUpdater
    updaterWired = true

    autoUpdater.autoDownload = true
    autoUpdater.autoInstallOnAppQuit = enabled
    autoUpdater.allowPrerelease = false
    autoUpdater.logger = null

    autoUpdater.on("update-available", (info) => {
        if (!enabled) return
        setStatus({ state: "available", version: info.version, notes: parseReleaseNotes(info.releaseNotes) })
    })
    autoUpdater.on("download-progress", (p) => {
        if (!enabled || isDownloaded()) return
        setStatus({ ...status, state: "available", progress: Math.max(0, Math.min(100, Math.round(p?.percent || 0))) })
    })
    autoUpdater.on("update-not-available", () => {
        if (!enabled) return
        setStatus({ state: "idle" })
    })
    autoUpdater.on("update-downloaded", (info) => {
        if (!enabled) return
        setStatus({ state: "downloaded", version: info.version, notes: parseReleaseNotes(info.releaseNotes), progress: 100 })
    })
    autoUpdater.on("error", (err) => {
        console.warn("[Updater] Error:", err?.message || String(err))
        if (enabled && status.state !== "downloaded") setStatus({ state: "error", message: "Could not check for updates." })
    })

    return autoUpdater
}
