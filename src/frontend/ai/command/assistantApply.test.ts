import { beforeEach, describe, expect, it, vi } from "vitest"

const m = vi.hoisted(() => {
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
            },
            get: () => value
        }
    }
    return {
        apiCalls: [] as [string, any][],
        historyCalls: [] as any[],
        historyAwaitCalls: [] as [string[], any][],
        checkedNames: [] as [string, string][],
        loadedShows: [] as string[],
        formatted: [] as [string, string][],
        timersCreated: [] as string[],
        stores: {
            activeDrawerTab: makeStore("shows"),
            activePage: makeStore("show"),
            activePopup: makeStore<any>(null),
            activeProject: makeStore<any>(null),
            activeShow: makeStore<any>(null),
            ai: makeStore<any>({ stt: {} }),
            aiSttStatus: makeStore<any>({ state: "idle" }),
            categories: makeStore({}),
            disabledServers: makeStore<any>({}),
            drawerTabsData: makeStore<any>({}),
            language: makeStore("en"),
            outLocked: makeStore(false),
            outputs: makeStore<any>({}),
            overlays: makeStore<any>({}),
            popupData: makeStore<any>({}),
            projects: makeStore<any>({ p1: { name: "Sunday", shows: [] } }),
            settingsTab: makeStore("general"),
            shows: makeStore<any>({ s1: { name: "Rock of Ages", locked: false } }),
            special: makeStore<any>({}),
            stageShows: makeStore<any>({}),
            templates: makeStore<any>({}),
            theme: makeStore("default"),
            themes: makeStore<any>({}),
            timers: makeStore<any>({})
        }
    }
})

vi.mock("../../stores", () => m.stores)
vi.mock("../../components/actions/api", () => ({
    API_ACTIONS: new Proxy(
        {},
        {
            get: (_t, key: string) => (arg: any) => {
                m.apiCalls.push([key, arg])
            }
        }
    )
}))
vi.mock("../../components/actions/apiHelper", () => ({ createProject: vi.fn() }))
vi.mock("../../components/actions/setupApi", () => ({ addSongToService: vi.fn(), getBibles: () => [], setBible: vi.fn() }))
vi.mock("../../components/drawer/bible/autopilot", () => ({ autopilotMode: m.stores.language, setAutopilotMode: vi.fn() }))
vi.mock("../../components/drawer/timers/timers", () => ({
    createNewTimer: (name: string) => {
        m.timersCreated.push(name)
        m.stores.timers.update((a: any) => ({ ...a, t_new: { name, type: "counter" } }))
        return "t_new"
    },
    resetTimer: vi.fn()
}))
vi.mock("../../components/export/project", () => ({ exportProject: vi.fn() }))
vi.mock("../../components/helpers/history", () => ({
    history: (arg: any) => m.historyCalls.push(arg),
    historyAwait: async (ids: string[], arg: any) => m.historyAwaitCalls.push([ids, arg])
}))
vi.mock("../../components/helpers/show", () => ({
    checkName: (name: string, id: string) => {
        m.checkedNames.push([name, id])
        return name === "Existing Song" ? "Existing Song 2" : name
    }
}))
vi.mock("../../components/helpers/output", () => ({ toggleOutputs: vi.fn() }))
vi.mock("../../components/helpers/setShow", () => ({
    loadShows: async (ids: string[]) => {
        m.loadedShows.push(...ids)
    }
}))
vi.mock("../../components/helpers/showActions", () => ({ startShow: vi.fn() }))
vi.mock("../../components/main/popups/setupWizard", () => ({ pickPrimaryOutputId: () => "" }))
vi.mock("../../components/output/clear", () => ({ clearBackground: vi.fn(), clearOverlays: vi.fn(), clearSlide: vi.fn(), clearTimers: vi.fn(), restoreOutput: vi.fn() }))
vi.mock("../../components/output/failSafe", () => ({ toggleLogo: vi.fn() }))
vi.mock("../../components/show/formatTextEditor", () => ({ formatText: (text: string, id: string) => m.formatted.push([text, id]) }))
vi.mock("../../components/show/getTextEditor", () => ({ getPlainEditorText: () => "[G]Praise" }))
vi.mock("../../components/songs/lineUp", () => ({ applySongFont: vi.fn(), openSongStyle: vi.fn() }))
vi.mock("../../components/songs/songTheme", () => ({ applySongTheme: vi.fn() }))
vi.mock("../../converters/importHelpers", () => ({ setTempShows: vi.fn() }))
vi.mock("../../IPC/main", () => ({ requestMain: vi.fn() }))
vi.mock("../../utils/request", () => ({ send: vi.fn() }))
vi.mock("../../utils/save", () => ({ save: vi.fn() }))
vi.mock("../../utils/ytSongLyrics", () => ({ buildShowFromStructuredLyrics: vi.fn() }))
vi.mock("../stt/stt", () => ({ SpeechToText: { setInputGainDb: vi.fn(), restartCapture: vi.fn() } }))

import { applyStep } from "./assistantApply"

describe("assistantApply execution contracts (qa-0930 #4, #5, #6, #7)", () => {
    beforeEach(() => {
        m.apiCalls.length = 0
        m.historyCalls.length = 0
        m.historyAwaitCalls.length = 0
        m.checkedNames.length = 0
        m.loadedShows.length = 0
        m.formatted.length = 0
        m.timersCreated.length = 0
        m.stores.timers.set({})
        m.stores.shows.set({ s1: { name: "Rock of Ages", locked: false } })
        m.stores.projects.set({ p1: { name: "Sunday", shows: [] } })
    })

    it("passes exact argument shapes to stage_message, stage_layout, create_timer, streaming, recording, and delete_service", async () => {
        await applyStep({ op: "stage_message", text: "5 mins left", label: "msg" })
        await applyStep({ op: "stage_layout", layoutId: "st1", label: "layout" })
        await applyStep({ op: "create_timer", name: "Offerings", seconds: 180, label: "timer" })
        await applyStep({ op: "streaming", on: true, label: "start stream" })
        await applyStep({ op: "streaming", on: false, label: "stop stream" })
        await applyStep({ op: "recording", on: true, label: "start rec" })
        await applyStep({ op: "delete_service", projectId: "p1", name: "Sunday", label: "del svc" })

        expect(m.apiCalls).toEqual([
            ["set_stage_message", { text: "5 mins left" }],
            ["change_stage_output_layout", { stageLayoutId: "st1" }],
            ["start_rtmp_stream", {}],
            ["stop_rtmp_stream", {}],
            ["start_output_recording", {}],
            ["delete_project", { id: "p1" }]
        ])
        expect(m.timersCreated).toEqual(["Offerings"])
        expect(m.stores.timers.get().t_new).toEqual({ name: "Offerings", type: "counter", start: 180, end: 0 })
    })

    it("loads shows before transpose/rename/lock, and renames via checkName + SHOWS replace history (qa-0930b #1 & qa-0930d #6)", async () => {
        await applyStep({ op: "transpose_song", songId: "s1", steps: 2, label: "transpose" })
        await applyStep({ op: "rename_song", songId: "s1", title: "Existing Song", label: "rename" })
        await applyStep({ op: "lock_song", songId: "s1", on: true, label: "lock" })

        expect(m.loadedShows).toEqual(["s1", "s1", "s1"])
        expect(m.formatted).toEqual([["[A]Praise", "s1"]])
        expect(m.checkedNames).toEqual([["Existing Song", "s1"]])
        expect(m.historyCalls).toContainEqual({ id: "SHOWS", newData: { data: [{ id: "s1", show: { name: "Existing Song 2" } }], replace: true }, location: { page: "drawer" } })
        expect(m.stores.shows.get().s1).toMatchObject({ locked: true })
    })
})
