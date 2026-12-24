import { EventEmitter } from "node:events"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mockApp = { isPackaged: true, getVersion: () => "0.5.2" }
const mockSendToMain = vi.fn()
const mockAutoUpdater = Object.assign(new EventEmitter(), {
    autoDownload: false,
    autoInstallOnAppQuit: false,
    allowPrerelease: true,
    logger: {} as any,
    checkForUpdates: vi.fn()
})

vi.mock("electron", () => ({ app: mockApp, BrowserWindow: { getAllWindows: () => [] }, Notification: { isSupported: () => false } }))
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
