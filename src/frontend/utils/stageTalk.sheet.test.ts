import { beforeEach, describe, expect, it, vi } from "vitest"

const { mockApiSend, mockBroadcast, mockGetBase64Path, mockRequestMain, stores } = vi.hoisted(() => {
    const makeStore = <T>(initial: T) => {
        let value = initial
        const subs = new Set<(v: T) => void>()
        return {
            subscribe(fn: (v: T) => void) {
                fn(value)
                subs.add(fn)
                return () => subs.delete(fn)
            },
            set(next: T) {
                value = next
                subs.forEach((fn) => fn(value))
            },
            update(fn: (v: T) => T) {
                value = fn(value)
                subs.forEach((f) => f(value))
            }
        }
    }
    return {
        mockApiSend: vi.fn(),
        mockBroadcast: vi.fn(),
        mockGetBase64Path: vi.fn(),
        mockRequestMain: vi.fn(),
        stores: {
            actions: makeStore({}),
            activeProject: makeStore(null),
            activeShow: makeStore(null),
            connections: makeStore<any>({ STAGE: {} }),
            events: makeStore({}),
            groups: makeStore({}),
            media: makeStore({}),
            metronome: makeStore({}),
            metronomeTimer: makeStore({}),
            outputs: makeStore<any>({ out1: { out: { slide: { id: "song1" } } } }),
            projects: makeStore({}),
            showsCache: makeStore<any>({}),
            stageShows: makeStore<any>({}),
            timeFormat: makeStore("24"),
            timers: makeStore({}),
            variables: makeStore({})
        }
    }
})

vi.mock("../../IPC/main", () => ({
    requestMain: (...args: any[]) => mockRequestMain(...args)
}))
vi.mock("../IPC/main", () => ({
    requestMain: (...args: any[]) => mockRequestMain(...args)
}))
vi.mock("../components/helpers/media", () => ({
    encodeFilePath: (p: string) => p,
    getBase64Path: (...args: any[]) => mockGetBase64Path(...args)
}))
vi.mock("./request", () => ({
    send: (...args: any[]) => mockBroadcast(...args)
}))
vi.mock("./sendData", () => ({
    arrayToObject: (a: any) => a,
    filterObjectArray: (a: any) => a,
    sendData: vi.fn(),
    setConnectedState: vi.fn()
}))
vi.mock("../components/actions/actions", () => ({ runAction: vi.fn() }))
vi.mock("../components/actions/api", () => ({ API_ACTIONS: {} }))
vi.mock("../components/helpers/output", () => ({ checkWindowCapture: vi.fn(), getFirstOutput: () => ({ id: "out1" }) }))
vi.mock("../components/helpers/projectProgress", () => ({ getCurrentProjectIndexes: vi.fn(), getProjectItems: vi.fn() }))
vi.mock("../components/helpers/show", () => ({ getGroupName: vi.fn(), getLayoutRef: vi.fn(() => []) }))
vi.mock("../components/helpers/shows", () => ({ _show: () => ({ get: () => null, layouts: () => ({ ref: () => [] }), media: () => ({ get: () => [] }) }) }))
vi.mock("../components/stage/stage", () => ({ getCustomStageLabel: () => "" }))
vi.mock("../components/chat/chat", () => ({
    receiveChatMessage: vi.fn(),
    receiveStageChatMessage: vi.fn(),
    receiveVoiceMessage: vi.fn(),
    stageChatMessages: stores.events,
    stageMessage: stores.timeFormat,
    teamMembers: stores.events
}))
vi.mock("./language", () => ({ translateText: (s: string) => s }))
vi.mock("./singerKeyStore", () => ({
    getShowTransposedForProject: (show: any) => ({ slides: show.slides || {}, key: show.meta?.key || "" })
}))
vi.mock("../stores", () => stores)
vi.mock("./../stores", () => stores)

import { clearSheetImagesCache, sheetImages } from "../components/songs/sheetPages"
import { receiveSTAGE } from "./stageTalk"

describe("stage SHOW_DATA sheet delivery, auth, and caching (QA #5)", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        clearSheetImagesCache()
        ;(globalThis as any).window = { api: { send: mockApiSend } }
        mockRequestMain.mockResolvedValue({ stat: { mtimeMs: 1000 } })
        mockGetBase64Path.mockResolvedValue("data:image/png;base64,AAA")
        stores.stageShows.set({ layout1: { name: "Band", password: "secret", disabled: false } })
        stores.connections.set({ STAGE: { "conn-unauthed": {}, "conn-authed": { active: "layout1" } } })
        stores.showsCache.set({
            song1: { name: "Grace", meta: { key: "G" }, slides: {}, media: {}, sheetMusic: { path: "/sheets/grace.png", name: "grace.png" } }
        })
    })

    it("blocks unauthenticated SHOW_DATA requests when any stage layout has a password", async () => {
        const res = receiveSTAGE.SHOW_DATA({ id: "song1" }, "conn-unauthed")
        await Promise.resolve()
        expect(res).toBeUndefined()
        expect(mockApiSend).not.toHaveBeenCalled()
        expect(mockBroadcast).not.toHaveBeenCalled()
    })

    it("unicasts attached sheet pages only to the requesting connectionId and caches by path", async () => {
        const first = receiveSTAGE.SHOW_DATA({ id: "song1" }, "conn-authed")
        expect(first?.id).toBe("song1")
        await vi.waitFor(() => expect(mockApiSend).toHaveBeenCalledTimes(1))

        expect(mockBroadcast).not.toHaveBeenCalled()
        expect(mockApiSend).toHaveBeenCalledWith("STAGE", {
            id: "conn-authed",
            channel: "MEDIA",
            data: { path: "/sheets/grace.png", value: ["data:image/png;base64,AAA"] }
        })

        // Second request for the same path uses the cache and does not re-render/re-read
        receiveSTAGE.SHOW_DATA({ id: "song1" }, "conn-authed")
        await vi.waitFor(() => expect(mockApiSend).toHaveBeenCalledTimes(2))
        expect(mockGetBase64Path).toHaveBeenCalledTimes(1)

        // Direct sheetImages calls also share the cache
        await sheetImages("/sheets/grace.png")
        expect(mockGetBase64Path).toHaveBeenCalledTimes(1)

        // N4: changing file mtime busts the cache
        mockRequestMain.mockResolvedValue({ stat: { mtimeMs: 2000 } })
        mockGetBase64Path.mockResolvedValueOnce("data:image/png;base64,BBB")
        expect(await sheetImages("/sheets/grace.png")).toEqual(["data:image/png;base64,BBB"])
        expect(mockGetBase64Path).toHaveBeenCalledTimes(2)
    })

    it("does not cache empty sheet results (QA N4)", async () => {
        mockGetBase64Path.mockResolvedValueOnce("")
        expect(await sheetImages("/sheets/not-ready.png")).toEqual([])

        mockGetBase64Path.mockResolvedValueOnce("data:image/png;base64,READY")
        expect(await sheetImages("/sheets/not-ready.png")).toEqual(["data:image/png;base64,READY"])
        expect(mockGetBase64Path).toHaveBeenCalledTimes(2)
    })
})
