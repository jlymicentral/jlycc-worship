import { EventEmitter } from "node:events"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mockApp = { isPackaged: true, getVersion: () => "0.5.2" }
const mockSendToMain = vi.fn()
const mockAutoUpdater = Object.assign(new EventEmitter(), {
    autoDownload: false,
    autoInstallOnAppQuit: false,
    allowPrerelease: true,
    logger: {} as any,
    checkForUpdates: vi.fn(),
    downloadUpdate: vi.fn(),
    quitAndInstall: vi.fn()
})

class MockCancellationToken {
    cancel = vi.fn()
}

vi.mock("electron", () => ({ app: mockApp }))
vi.mock("./IPC/main", () => ({ sendToMain: mockSendToMain }))
vi.mock("electron-updater", () => ({ autoUpdater: mockAutoUpdater, CancellationToken: MockCancellationToken }))

describe("updater downloadPromise & cancellation", () => {
    const origPlatform = process.platform

    beforeEach(() => {
        vi.resetModules()
        mockSendToMain.mockClear()
        mockAutoUpdater.removeAllListeners()
        mockAutoUpdater.checkForUpdates.mockReset()
        mockAutoUpdater.downloadUpdate.mockReset()
        Object.defineProperty(process, "platform", { value: "win32", configurable: true })
    })

    it("swallows downloadPromise rejection and cancels active download when toggled off", async () => {
        const cancel = vi.fn()
        let rejectDownload!: (err: Error) => void
        const downloadPromise = new Promise<string[]>((_res, rej) => {
            rejectDownload = rej
        })
        mockAutoUpdater.checkForUpdates.mockResolvedValue({
            cancellationToken: { cancel },
            downloadPromise
        })

        const unhandled: unknown[] = []
        const onUnhandled = (reason: unknown) => unhandled.push(reason)
        process.on("unhandledRejection", onUnhandled)

        try {
            const { setAutoUpdate, checkForUpdates } = await import("./updater")
            setAutoUpdate(true)
            await checkForUpdates()

            // Toggle off cancels the active download and resets status to idle
            setAutoUpdate(false)
            expect(cancel).toHaveBeenCalledTimes(1)

            // Rejecting downloadPromise (e.g. SHA-512 mismatch / drop) must not trigger unhandledRejection
            rejectDownload(new Error("sha512 checksum mismatch"))
            await new Promise((r) => setTimeout(r, 20))
            expect(unhandled).toEqual([])
        } finally {
            process.off("unhandledRejection", onUnhandled)
            Object.defineProperty(process, "platform", { value: origPlatform, configurable: true })
        }
    })
})

describe("update prompt wiring", () => {
    const origPlatform = process.platform
    const info = { version: "0.5.3" }
    const dialogs = () => mockSendToMain.mock.calls.filter(([id]) => id === "UPDATE_OPEN_DIALOG").length

    async function load() {
        const updater = await import("./updater")
        updater.setAutoUpdate(true)
        mockAutoUpdater.checkForUpdates.mockResolvedValue(null)
        await updater.checkForUpdates()
        return updater
    }

    beforeEach(() => {
        vi.resetModules()
        vi.useFakeTimers()
        mockSendToMain.mockClear()
        mockAutoUpdater.removeAllListeners()
        mockAutoUpdater.checkForUpdates.mockReset()
        mockAutoUpdater.downloadUpdate.mockReset()
        mockAutoUpdater.quitAndInstall.mockReset()
        Object.defineProperty(process, "platform", { value: "win32", configurable: true })
    })
    afterEach(() => {
        vi.useRealTimers()
        Object.defineProperty(process, "platform", { value: origPlatform, configurable: true })
    })

    it("idle: opens the dialog, and stays silent after an answer, even when going live", async () => {
        const updater = await load()
        mockAutoUpdater.emit("update-available", info)
        expect(dialogs()).toBe(1)

        updater.setUpdateAnswered()
        mockAutoUpdater.emit("update-downloaded", info)
        updater.setOutputLive(true)
        expect(dialogs()).toBe(1)
    })

    it("live: badge only, never a dialog, also after the output is cleared", async () => {
        const updater = await load()
        updater.setOutputLive(true)
        mockAutoUpdater.emit("update-available", info)
        updater.setOutputLive(false)
        mockAutoUpdater.emit("update-downloaded", info)
        expect(dialogs()).toBe(0)
    })

    it("Update Now closes the app normally first; the installer runs only at the end of exit", async () => {
        const close = vi.fn()
        const updater = await load()
        mockAutoUpdater.emit("update-available", info)
        await updater.installUpdateNow(close) // still downloading
        expect(close).not.toHaveBeenCalled()

        mockAutoUpdater.emit("update-downloaded", info)
        expect(close).toHaveBeenCalledTimes(1)
        expect(mockAutoUpdater.quitAndInstall).not.toHaveBeenCalled() // the show is being saved

        expect(updater.isInstallPending()).toBe(true) // closing windows must not quit the app before the installer call
        expect(await updater.quitAndInstallIfRequested()).toBe(true)
        expect(mockAutoUpdater.quitAndInstall).toHaveBeenCalledTimes(1)
        expect(mockAutoUpdater.quitAndInstall).toHaveBeenCalledWith(false, true) // not silent, reopen the app
    })

    it("a kept-open app (quit question cancelled) does not install on a later close", async () => {
        const updater = await load()
        mockAutoUpdater.emit("update-available", info)
        mockAutoUpdater.emit("update-downloaded", info)
        await updater.installUpdateNow(vi.fn())
        updater.cancelInstallOnExit()
        expect(await updater.quitAndInstallIfRequested()).toBe(false)
        expect(mockAutoUpdater.quitAndInstall).not.toHaveBeenCalled()
    })

    it("no install while live, or after the output went live, or after Later", async () => {
        const close = vi.fn()
        const updater = await load()
        mockAutoUpdater.emit("update-available", info)
        await updater.installUpdateNow(close)
        updater.setUpdateAnswered() // Later
        mockAutoUpdater.emit("update-downloaded", info)
        expect(close).not.toHaveBeenCalled()

        await updater.installUpdateNow(close) // downloaded: closes at once
        updater.setOutputLive(true)
        expect(await updater.quitAndInstallIfRequested()).toBe(false)
        await updater.installUpdateNow(close)
        expect(close).toHaveBeenCalledTimes(1)
    })

    it("failed download after Update now never restarts on a later retry", async () => {
        const updater = await load()
        mockAutoUpdater.emit("update-available", info)
        await updater.installUpdateNow(vi.fn())
        mockAutoUpdater.emit("error", new Error("network drop"))
        mockAutoUpdater.emit("update-downloaded", info)
        expect(mockAutoUpdater.quitAndInstall).not.toHaveBeenCalled()
    })

    it("going live cancels a pending installAfterDownload", async () => {
        const updater = await load()
        mockAutoUpdater.emit("update-available", info)
        await updater.installUpdateNow(vi.fn())
        updater.setOutputLive(true)
        updater.setOutputLive(false)
        mockAutoUpdater.emit("update-downloaded", info)
        expect(mockAutoUpdater.quitAndInstall).not.toHaveBeenCalled()
    })

    it("Update now while available does not re-check or flip state to checking", async () => {
        const updater = await load()
        mockAutoUpdater.emit("update-available", info)
        mockAutoUpdater.checkForUpdates.mockClear()
        mockSendToMain.mockClear()

        await updater.installUpdateNow(vi.fn())
        expect(mockAutoUpdater.checkForUpdates).not.toHaveBeenCalled()
        expect(mockSendToMain.mock.calls.some(([id, data]) => id === "UPDATE_STATUS" && data?.state === "checking")).toBe(false)
    })

    it("Notify only keeps autoDownload & autoInstallOnAppQuit false and downloads only on explicit user action", async () => {
        const close = vi.fn()
        const updater = await import("./updater")
        updater.setAutoUpdate(true)
        updater.setAutoUpdateConsent(false)
        mockAutoUpdater.checkForUpdates.mockResolvedValue({ downloadPromise: null })
        mockAutoUpdater.downloadUpdate.mockResolvedValue(["installer.exe"])

        await updater.checkForUpdates()
        expect(mockAutoUpdater.autoDownload).toBe(false)
        expect(mockAutoUpdater.autoInstallOnAppQuit).toBe(false)
        expect(mockAutoUpdater.downloadUpdate).not.toHaveBeenCalled()

        mockAutoUpdater.emit("update-available", info)
        expect(mockAutoUpdater.downloadUpdate).not.toHaveBeenCalled()

        await updater.installUpdateNow(close)
        expect(mockAutoUpdater.downloadUpdate).toHaveBeenCalledTimes(1)
        expect(mockAutoUpdater.autoInstallOnAppQuit).toBe(false)

        mockAutoUpdater.emit("update-downloaded", info)
        expect(close).toHaveBeenCalledTimes(1)
        expect(await updater.quitAndInstallIfRequested()).toBe(true)
        expect(mockAutoUpdater.quitAndInstall).toHaveBeenCalledTimes(1)
    })

    it("cancelling quit after installUpdateNow in Notify only does not flip consent or auto-install on later close", async () => {
        const updater = await import("./updater")
        updater.setAutoUpdate(true)
        updater.setAutoUpdateConsent(false)
        mockAutoUpdater.checkForUpdates.mockResolvedValue({ downloadPromise: null })
        mockAutoUpdater.downloadUpdate.mockResolvedValue(["installer.exe"])
        await updater.checkForUpdates()

        mockAutoUpdater.emit("update-available", info)
        mockAutoUpdater.emit("update-downloaded", info)

        await updater.installUpdateNow(vi.fn())
        expect(mockAutoUpdater.autoInstallOnAppQuit).toBe(false)
        expect(mockAutoUpdater.autoDownload).toBe(false)

        updater.cancelInstallOnExit()
        expect(mockAutoUpdater.autoInstallOnAppQuit).toBe(false)
        expect(await updater.quitAndInstallIfRequested()).toBe(false)
        expect(mockAutoUpdater.quitAndInstall).not.toHaveBeenCalled()
    })

    it("switching from Automatic to Notify only mid-download cancels the background download", async () => {
        const cancel = vi.fn()
        const updater = await import("./updater")
        updater.setAutoUpdate(true)
        updater.setAutoUpdateConsent(true)
        mockAutoUpdater.checkForUpdates.mockResolvedValue({
            cancellationToken: { cancel },
            downloadPromise: new Promise(() => {})
        })

        await updater.checkForUpdates()
        expect(mockAutoUpdater.autoDownload).toBe(true)
        expect(mockAutoUpdater.autoInstallOnAppQuit).toBe(true)

        mockAutoUpdater.emit("update-available", info)
        mockAutoUpdater.emit("download-progress", { percent: 35 })

        updater.setAutoUpdateConsent(false)
        expect(cancel).toHaveBeenCalledTimes(1)
        expect(mockAutoUpdater.autoDownload).toBe(false)
        expect(mockAutoUpdater.autoInstallOnAppQuit).toBe(false)
        const lastStatus = mockSendToMain.mock.calls.filter(([id]) => id === "UPDATE_STATUS").at(-1)?.[1]
        expect(lastStatus?.state).toBe("available")
        expect(lastStatus?.progress).toBeUndefined()
    })
})
