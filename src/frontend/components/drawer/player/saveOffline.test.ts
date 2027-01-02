import { get } from "svelte/store"
import { describe, expect, it, vi } from "vitest"

const requestMain = vi.fn()
const newToast = vi.fn()
vi.mock("../../../IPC/main", () => ({ requestMain: (...args: unknown[]) => requestMain(...args) }))
vi.mock("../../../utils/common", () => ({ newToast: (message: string) => newToast(message) }))
vi.mock("../../../stores", async () => ({ playerVideos: (await import("svelte/store")).writable({}) }))

import { playerVideos } from "../../../stores"
import { blockedBackground, checkSavedFiles, downloads, missingFiles, saveOffline } from "./saveOffline"

describe("saveOffline", () => {
    it("downloads once per video and keeps the local path", async () => {
        playerVideos.set({ a: { name: "Loop", type: "youtube", id: "aqz-KE-bpKQ?list=x" } } as any)
        let finish: (value: unknown) => void = () => {}
        requestMain.mockReturnValue(new Promise((resolve) => (finish = resolve)))

        const first = saveOffline("a")
        await saveOffline("a") // second click while downloading
        expect(requestMain).toHaveBeenCalledTimes(1)
        expect(get(downloads)["youtube-aqz-KE-bpKQ"].status).toBe("downloading")

        finish({ path: "/videos/loop.mp4" })
        await first
        expect((get(playerVideos) as any).a.localPath).toBe("/videos/loop.mp4")
        expect(get(downloads)["youtube-aqz-KE-bpKQ"].status).toBe("done")
    })

    it("shows the error and stays not downloaded", async () => {
        playerVideos.set({ b: { name: "Loop", type: "youtube", id: "aqz-KE-bpKQ" } } as any)
        requestMain.mockResolvedValue({ error: "bot check" })
        await saveOffline("b")
        expect((get(playerVideos) as any).b.localPath).toBeUndefined()
        expect(get(downloads)["youtube-aqz-KE-bpKQ"]).toMatchObject({ rid: "b", status: "error", error: "bot check" })
        expect(newToast).toHaveBeenLastCalledWith('Could not download "Loop". bot check')
    })
})

describe("blockedBackground", () => {
    it("blocks only a background of a YouTube video that is not downloaded", () => {
        playerVideos.set({ online: { type: "youtube" }, saved: { type: "youtube", localPath: "/v.mp4" }, vimeo: { type: "vimeo" } } as any)
        expect(blockedBackground({ id: "online", isStandalone: false })).toBe(true)
        expect(blockedBackground({ id: "other", path: "online", isStandalone: false })).toBe(true)
        expect(blockedBackground({ id: "saved", isStandalone: false })).toBe(false)
        expect(blockedBackground({ id: "vimeo", isStandalone: false })).toBe(false)
        expect(blockedBackground({ id: "online" })).toBe(true) // no flag counts as background
        expect(blockedBackground({ id: "online", isStandalone: true })).toBe(false) // full screen
        expect(blockedBackground(null)).toBe(false) // clearing
    })
})

describe("saved file on this computer", () => {
    it("treats a missing file as not downloaded until it is back", async () => {
        playerVideos.set({ a: { type: "youtube", localPath: "/other-pc/v.mp4" } } as any)
        requestMain.mockResolvedValue({ exists: false })
        await checkSavedFiles()
        expect(blockedBackground({ id: "a", isStandalone: false })).toBe(true)

        requestMain.mockResolvedValue(undefined) // no answer changes nothing
        await checkSavedFiles()
        expect(get(missingFiles)["/other-pc/v.mp4"]).toBe(true)

        requestMain.mockResolvedValue({ exists: true })
        await checkSavedFiles()
        expect(blockedBackground({ id: "a", isStandalone: false })).toBe(false)
    })
})

describe("Retry on a deleted library video", () => {
    it("removes the row and says why", async () => {
        requestMain.mockReset()
        downloads.set({ "youtube-x": { rid: "gone", name: "Old", status: "error" } })
        playerVideos.set({})
        await saveOffline("gone")
        expect(get(downloads)).toEqual({})
        expect(requestMain).not.toHaveBeenCalled()
        expect(newToast).toHaveBeenLastCalledWith("This video is no longer in the library.")
    })
})
