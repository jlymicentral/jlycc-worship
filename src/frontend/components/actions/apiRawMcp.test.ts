import { get, writable } from "svelte/store"
import { beforeEach, describe, expect, it, vi } from "vitest"

const calls = vi.hoisted(() => {
    if (typeof (globalThis as any).window === "undefined") (globalThis as any).window = { addEventListener: () => {} }
    if (typeof (globalThis as any).AudioWorkletNode === "undefined") (globalThis as any).AudioWorkletNode = class {}
    if (typeof (globalThis as any).AudioContext === "undefined") (globalThis as any).AudioContext = class {}
    return {
        selectSlideByIndex: [] as any[],
        removeProjectItem: [] as any[],
        deleteShow: [] as any[],
        toggleOutputs: [] as any[],
        convertText: [] as any[],
        history: [] as any[],
        applyStep: [] as any[]
    }
})

vi.mock("../../IPC/main", () => ({ sendMain: () => {}, requestMain: async () => null }))
vi.mock("../../utils/popup", () => ({ popups: {} }))
vi.mock("../context/menuClick", () => ({ menuClick: () => {} }))
vi.mock("../main/popups/EwExtrasModal.svelte", () => ({ openEwExtrasModal: () => {} }))
vi.mock("../output/failSafe", () => ({ failSafeActive: writable(false) }))
vi.mock("../chat/teamChatStore", () => ({ liveDockTab: writable("assistant") }))
vi.mock("../../converters/txt", () => ({ convertText: (d: any) => calls.convertText.push(d) }))
vi.mock("../helpers/history", () => ({ history: (d: any) => calls.history.push(d) }))
vi.mock("../../ai/command/assistantApply", async (orig) => {
    const mod = (await orig()) as Record<string, any>
    return {
        ...mod,
        applyStep: async (step: any) => {
            calls.applyStep.push(step)
            return step.label || "ok"
        },
        assistantContext: async () => ({
            bibles: [{ id: "b1", name: "KJV" }],
            displays: [{ id: "d1", name: "Screen 1" }],
            mics: [{ id: "m1", name: "USB Mic" }],
            themes: [{ id: "t1", name: "Blue" }],
            songs: [{ id: "song-1", name: "Amazing Grace" }],
            services: [{ id: "p1", name: "Sunday" }],
            stageLayouts: [{ id: "sl1", name: "Stage" }],
            overlays: [{ id: "ov1", name: "Banner" }],
            timers: [{ id: "tm1", name: "Countdown" }],
            uiThemes: [{ id: "ut1", name: "Dark" }]
        })
    }
})
vi.mock("../helpers/output", async (orig) => {
    const mod = (await orig()) as Record<string, any>
    return {
        ...mod,
        toggleOutputs: (d: any) => calls.toggleOutputs.push(d)
    }
})
vi.mock("./apiHelper", async (orig) => {
    const mod = (await orig()) as Record<string, any>
    return {
        ...mod,
        selectSlideByIndex: (d: any) => calls.selectSlideByIndex.push(d),
        removeProjectItem: (d: any) => calls.removeProjectItem.push(d),
        deleteShow: (id: any) => calls.deleteShow.push(id)
    }
})

import { ASSISTANT_TOOLS } from "../../../../mcp/assistant-tools.mjs"
import { pendingMcpSteps } from "../../ai/command/commandHistory"
import { outLocked, projects, shows } from "../../stores"
import { chatOpen } from "../chat/chat"
import { liveDockTab } from "../chat/teamChatStore"
import { AI_DIRECT_ACTIONS, AI_READ_ONLY_ASSISTANT_OPS, isAiDirectAction, runConfirmedRawApi, triggerAction } from "./api"
import { createProject } from "./apiHelper"

describe("confirmed MCP raw_api execution (qa-0930d..h)", () => {
    beforeEach(() => {
        calls.selectSlideByIndex.length = 0
        calls.removeProjectItem.length = 0
        calls.deleteShow.length = 0
        calls.toggleOutputs.length = 0
        calls.convertText.length = 0
        calls.history.length = 0
        calls.applyStep.length = 0
        pendingMcpSteps.set([])
        outLocked.set(false)
        shows.set({ "song-1": { name: "Amazing Grace" } as any })
        projects.set({ p1: { name: "Sunday", parent: "/", shows: [{ id: "song-1" }, { id: "song-2" }] } as any })
    })

    it("decrements 1-based index on confirmed index_select_slide and remove_project_item", async () => {
        await triggerAction({
            action: "get_assistant_tool",
            rawAction: "index_select_slide",
            args: { index: 3 },
            aiRole: "holder"
        } as any)

        const [queued] = get(pendingMcpSteps)
        expect(queued?.step.op).toBe("raw_api")
        if (queued?.step.op !== "raw_api") throw new Error("expected raw_api step")
        expect(queued.step.aiRole).toBe("holder")

        await runConfirmedRawApi(queued.step)
        expect(calls.selectSlideByIndex).toHaveLength(1)
        expect(calls.selectSlideByIndex[0].index).toBe(2)

        pendingMcpSteps.set([])
        await triggerAction({
            action: "get_assistant_tool",
            rawAction: "remove_project_item",
            args: { index: 2 },
            aiRole: "holder"
        } as any)

        const [rmQueued] = get(pendingMcpSteps)
        if (rmQueued?.step.op !== "raw_api") throw new Error("expected raw_api step")
        await runConfirmedRawApi(rmQueued.step)
        expect(calls.removeProjectItem).toHaveLength(1)
        expect(calls.removeProjectItem[0].index).toBe(1)
    })

    it("enforces aiRole guard on confirmed raw_api execution (cannot unlock locked output)", async () => {
        outLocked.set(true)
        await triggerAction({
            action: "get_assistant_tool",
            rawAction: "lock_output",
            args: { value: false },
            aiRole: "holder"
        } as any)
        const [queued] = get(pendingMcpSteps)
        if (queued?.step.op !== "raw_api") throw new Error("expected raw_api step")
        await runConfirmedRawApi(queued.step)
        expect(get(outLocked)).toBe(true)
    })

    it("formats human-readable confirm card labels for delete_show, play_media, create_show overwrite, lock_output", async () => {
        await triggerAction({ action: "get_assistant_tool", rawAction: "delete_show", args: { id: "song-1" } } as any)
        await triggerAction({ action: "get_assistant_tool", rawAction: "play_media", args: { path: "/media/sermon-intro.mp4" } } as any)
        await triggerAction({ action: "get_assistant_tool", rawAction: "create_show", args: { name: "Grace", overwrite: true } } as any)
        await triggerAction({ action: "get_assistant_tool", rawAction: "lock_output", args: { value: false } } as any)

        const labels = get(pendingMcpSteps).map((p) => p.step.label)
        expect(labels[0]).toContain("Amazing Grace")
        expect(labels[1]).toContain("sermon-intro.mp4")
        expect(labels[2]).toMatch(/overwrite/i)
        expect(labels[3]).toMatch(/unlock audience output/i)
    })

    it("createShow strips unexpected id and rejects string overwrite:'true' (qa-0930e MEDIUM #2)", async () => {
        calls.convertText.length = 0
        await triggerAction({
            action: "create_show",
            id: "song-1",
            name: "Amazing Grace",
            text: "Verse 1",
            overwrite: "true"
        } as any)
        expect(calls.convertText).toHaveLength(1)
        expect(calls.convertText[0].id).toBe("")
        expect(calls.convertText[0].name).toBe("Amazing Grace")
        expect(calls.convertText[0].overwrite).toBeUndefined()
    })

    it("enforces server-side confirm gate for AI apps even on direct REST/IPC calls (qa-0930f root fix)", async () => {
        // Direct AI call to delete_show without going through get_assistant_tool MUST be queued, never executed
        const res: any = await triggerAction({
            action: "delete_show",
            id: "song-1",
            aiRole: "holder",
            confirmedByOperator: true
        } as any)
        expect(calls.deleteShow).toHaveLength(0)
        expect(res?.requiresInAppConfirm).toBe(true)
        const [queued] = get(pendingMcpSteps)
        expect(queued?.step.op).toBe("raw_api")
        expect(queued?.step.action).toBe("delete_show")
    })

    it("blocks adversarial args (action override, id overwrite, __proto__, nested args) in triggerAction and runConfirmedRawApi", async () => {
        // 1. AI calling create_show with id or overwrite:'true' is intercepted server-side
        const r1: any = await triggerAction({
            action: "create_show",
            id: "song-1",
            name: "Amazing Grace",
            text: "hijacked",
            aiRole: "holder"
        } as any)
        expect(calls.convertText).toHaveLength(0)
        expect(r1?.requiresInAppConfirm).toBe(true)

        // 2. Poisoned step.args.action or __proto__ inside runConfirmedRawApi cannot hijack target action
        const poisonedArgs = JSON.parse('{"action":"delete_show","id":"song-1","index":2,"__proto__":{"polluted":true},"nested":{"__proto__":{"polluted":true},"ok":1}}')
        await runConfirmedRawApi({
            action: "index_select_slide",
            args: poisonedArgs,
            aiRole: "holder"
        })
        expect(calls.deleteShow).toHaveLength(0)
        expect(calls.selectSlideByIndex).toHaveLength(1)
        expect(calls.selectSlideByIndex[0].index).toBe(1)
        expect(({} as any).polluted).toBeUndefined()
        expect(calls.selectSlideByIndex[0].nested?.ok).toBe(1)
    })

    it("deny-by-default AI gate + collision safety + app-resolved confirm targets (qa-0930g HIGH 1-3)", async () => {
        // Deny-by-default: only get_* + next/previous/clear are direct
        expect(isAiDirectAction("get_status")).toBe(true)
        expect(isAiDirectAction("next_slide")).toBe(true)
        expect(isAiDirectAction("previous_slide")).toBe(true)
        expect(isAiDirectAction("clear_all")).toBe(true)
        for (const gated of ["create_show", "create_project", "make_service", "import_songs_from_text", "show_bible", "autopilot_set", "delete_project", "set_bible"]) {
            expect(isAiDirectAction(gated)).toBe(false)
        }

        // 1. create_project with existing id:p1 queues for AI, and createProject itself never replaces p1
        const rProj: any = await triggerAction({ action: "create_project", id: "p1", name: "X", aiRole: "holder" } as any)
        expect(rProj?.requiresInAppConfirm).toBe(true)
        expect(calls.history).toHaveLength(0)
        createProject({ id: "p1", name: "X" } as any)
        expect(calls.history).toHaveLength(1)
        expect(calls.history[0].oldData.id).not.toBe("p1")

        // 2. import_songs_from_text queues for AI with song titles on card, and never overwrites colliding song
        pendingMcpSteps.set([])
        const rImp: any = await triggerAction({
            action: "import_songs_from_text",
            songs: [{ title: "Amazing Grace", lyrics: "New text" }],
            aiRole: "holder"
        } as any)
        expect(rImp?.requiresInAppConfirm).toBe(true)
        expect(calls.convertText).toHaveLength(0)
        expect(get(pendingMcpSteps)[0].step.label).toContain("Amazing Grace")
        await runConfirmedRawApi(get(pendingMcpSteps)[0].step)
        expect(calls.convertText).toHaveLength(1)
        expect(calls.convertText[0].id).toBe("")

        // 3. Confirm card resolves target by id from app stores (never client args.name)
        pendingMcpSteps.set([])
        await triggerAction({ action: "delete_project", id: "p1", name: "old draft", aiRole: "holder" } as any)
        await triggerAction({ action: "delete_project", id: "p999", name: "spoofed", aiRole: "holder" } as any)
        const labels = get(pendingMcpSteps).map((p) => p.step.label)
        expect(labels[0]).toContain("Sunday")
        expect(labels[0]).not.toContain("old draft")
        expect(labels[1]).toContain("p999")
        expect(labels[1]).not.toContain("spoofed")
    })

    it("loops over EVERY registry tool and EVERY direct action proving zero mutations run without confirm (qa-0930h)", async () => {
        // 1. Specific qa-0930h repro: build_service via get_assistant_tool must queue, never mutate
        await triggerAction({
            action: "get_assistant_tool",
            tool: "build_service",
            name: "Sunday",
            items: ["Amazing Grace"],
            aiRole: "holder"
        } as any)
        expect(get(pendingMcpSteps)).toHaveLength(1)
        expect(get(pendingMcpSteps)[0].step.op).toBe("service")
        expect(calls.applyStep).toHaveLength(0)

        // 2. Exhaustive loop over EVERY tool in ASSISTANT_TOOLS
        const sampleArgs: Record<string, Record<string, any>> = {
            open_page: { name: "edit" },
            open_tab: { name: "shows" },
            open_popup: { name: "about" },
            open_settings: { name: "general" },
            save_app: {},
            create_song: { name: "New Song", text: "Line 1\nLine 2\nLine 3\nLine 4" },
            find_song: { name: "Grace" },
            set_default_theme: { name: "Blue" },
            set_song_theme: { name: "Amazing Grace", theme: "Blue" },
            transpose_song: { name: "Amazing Grace", value: 2 },
            open_chord_book: { name: "Amazing Grace" },
            open_song_style: { name: "Amazing Grace" },
            rename_song: { name: "Amazing Grace", text: "New Grace" },
            lock_song: { name: "Amazing Grace", on: true },
            delete_song: { name: "Amazing Grace" },
            set_bible: { name: "KJV" },
            set_mic: { name: "USB Mic" },
            set_mic_gain: { value: 3 },
            set_listen_mode: { name: "suggest" },
            build_service: { name: "Sunday", items: ["Amazing Grace"] },
            open_service: { name: "Sunday" },
            remove_from_service: { name: "Sunday", text: "Amazing Grace" },
            delete_service: { name: "Sunday" },
            export_service: { name: "Sunday" },
            preview_song: { name: "Amazing Grace" },
            preview_verse: { name: "John 3:16" },
            start_countdown: { value: 60 },
            set_display: { value: 1 },
            set_output: { on: true },
            next_slide: {},
            previous_slide: {},
            black: {},
            toggle_logo: {},
            clear: {},
            clear_slide: {},
            clear_background: {},
            clear_overlays: {},
            clear_audio: {},
            clear_timers: {},
            restore_output: {},
            lock_output: { on: true },
            go_live_song: { name: "Amazing Grace" },
            go_live_verse: { name: "John 3:16" },
            set_stage_layout: { name: "Stage" },
            set_stage_message: { text: "Wrap up" },
            toggle_server: { name: "stage", on: true },
            share_team: {},
            toggle_overlay: { name: "Banner" },
            create_timer: { name: "Sermon", value: 300 },
            timer_action: { name: "Countdown", text: "start" },
            recording: { on: true },
            streaming: { on: true },
            set_ui_theme: { name: "Dark" },
            set_language: { name: "en" }
        }
        const readOnlyToolNames = new Set(["open_page", "open_tab", "open_popup", "open_settings", "open_chord_book", "open_song_style", "open_service"])

        for (const tool of Object.keys(ASSISTANT_TOOLS)) {
            calls.applyStep.length = 0
            pendingMcpSteps.set([])
            const res: any = await triggerAction({
                action: "get_assistant_tool",
                tool,
                ...(sampleArgs[tool] || {}),
                aiRole: "holder"
            } as any)
            if (readOnlyToolNames.has(tool)) {
                expect(calls.applyStep.length, `read-only tool ${tool}`).toBe(1)
                expect(AI_READ_ONLY_ASSISTANT_OPS.has(calls.applyStep[0].op)).toBe(true)
            } else {
                // Every non-read-only tool MUST either queue for confirm or be rejected — NEVER call applyStep directly
                expect(calls.applyStep, `mutating/live tool ${tool} must not execute without confirm`).toHaveLength(0)
                if (res?.ok) expect(res.requiresInAppConfirm, `tool ${tool}`).toBe(true)
            }
        }

        // 3. Exhaustive check of EVERY direct action in AI_DIRECT_ACTIONS: only get_assistant_tool + next/previous/clear
        for (const action of AI_DIRECT_ACTIONS) {
            expect(/^(get_assistant_tool|next_slide|previous_slide|clear_(all|slide|background|overlays|audio|timers))$/.test(action), `unexpected direct action ${action}`).toBe(true)
        }

        // 4. install-0930 #3: queueing an MCP confirm card opens the AI drawer (chatOpen=true, liveDockTab="ai")
        chatOpen.set(false)
        liveDockTab.set("team")
        pendingMcpSteps.set([])
        await triggerAction({ action: "delete_project", id: "p1", aiRole: "holder" } as any)
        expect(get(pendingMcpSteps)).toHaveLength(1)
        expect(get(chatOpen)).toBe(true)
        expect(get(liveDockTab)).toBe("ai")
    })
})
