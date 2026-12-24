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
    quitAndInstall: vi.fn()
})

const mockNotificationShow = vi.fn()
class MockNotification {
    static isSupported = () => true
    on = vi.fn()
    show = mockNotificationShow
}

vi.mock("electron", () => ({ app: mockApp, BrowserWindow: { getAllWindows: () => [] }, Notification: MockNotification }))
vi.mock("./IPC/main", () => ({ sendToMain: mockSendToMain }))
vi.mock("electron-updater", () => ({ autoUpdater: mockAutoUpdater }))

describe("updater downloadPromise & cancellation", () => {
    const origPlatform = process.platform

    beforeEach(() => {
        vi.resetModules()
        mockSendToMain.mockClear()
        mockAutoUpdater.removeAllListeners()
        mockAutoUpdater.checkForUpdates.mockReset()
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
        mockNotificationShow.mockClear()
        mockAutoUpdater.removeAllListeners()
        mockAutoUpdater.checkForUpdates.mockReset()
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
        expect(mockNotificationShow).not.toHaveBeenCalled()
    })

    it("live: one notification and never a dialog, also after the output is cleared", async () => {
        const updater = await load()
        updater.setOutputLive(true)
        mockAutoUpdater.emit("update-available", info)
        mockAutoUpdater.emit("download-progress", { percent: 50 })
        updater.setOutputLive(false)
        mockAutoUpdater.emit("update-downloaded", info)
        updater.setOutputLive(true)
        expect(mockNotificationShow).toHaveBeenCalledTimes(1)
        expect(dialogs()).toBe(0)
    })

    it("going live before an answer sends the notification", async () => {
        const updater = await load()
        mockAutoUpdater.emit("update-available", info)
        updater.setOutputLive(true)
        expect(mockNotificationShow).toHaveBeenCalledTimes(1)
    })

    it("failed download after Update now never restarts on a later retry", async () => {
        const updater = await load()
        mockAutoUpdater.emit("update-available", info)
        await updater.installUpdateNow()
        mockAutoUpdater.emit("error", new Error("network drop"))
        mockAutoUpdater.emit("update-downloaded", info)
        expect(mockAutoUpdater.quitAndInstall).not.toHaveBeenCalled()
    })

    it("going live cancels a pending installAfterDownload", async () => {
        const updater = await load()
        mockAutoUpdater.emit("update-available", info)
        await updater.installUpdateNow()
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

        await updater.installUpdateNow()
        expect(mockAutoUpdater.checkForUpdates).not.toHaveBeenCalled()
        expect(mockSendToMain.mock.calls.some(([id, data]) => id === "UPDATE_STATUS" && data?.state === "checking")).toBe(false)
    })
})
