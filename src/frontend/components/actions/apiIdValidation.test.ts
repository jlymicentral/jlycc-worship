import { get, writable } from "svelte/store"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
    if (typeof (globalThis as any).window === "undefined") (globalThis as any).window = { addEventListener: () => {} }
    if (typeof (globalThis as any).AudioWorkletNode === "undefined") (globalThis as any).AudioWorkletNode = class {}
    if (typeof (globalThis as any).AudioContext === "undefined") (globalThis as any).AudioContext = class {}
})

vi.mock("../../IPC/main", () => ({ sendMain: () => {}, requestMain: async () => null }))
vi.mock("../../utils/popup", () => ({ popups: {} }))
vi.mock("../context/menuClick", () => ({ menuClick: () => {} }))
vi.mock("../main/popups/EwExtrasModal.svelte", () => ({ openEwExtrasModal: () => {} }))
vi.mock("../output/failSafe", () => ({ failSafeActive: writable(false) }))
vi.mock("../chat/teamChatStore", () => ({ liveDockTab: writable("assistant") }))

// Uses the REAL history() and REAL projects store (no history mock) to verify qa-0930h HIGH #1
import { pendingMcpSteps } from "../../ai/command/commandHistory"
import { projects } from "../../stores"
import { triggerAction } from "./api"

describe("AI id type validation with real history (qa-0930h HIGH #1)", () => {
    beforeEach(() => {
        pendingMcpSteps.set([])
        projects.set({
            p1: { name: "Sunday", parent: "/", created: 1, shows: [{ id: "song-1" }] } as any
        })
    })

    it("rejects non-string or empty id (array, number, object, empty string) before lookup or queueing and leaves projects intact", async () => {
        for (const badId of [["p1"], 123, "", "   ", { toString: () => "p1" }, null]) {
            const res: any = await triggerAction({
                action: "delete_project",
                id: badId,
                name: "old draft",
                aiRole: "holder"
            } as any)
            expect(res?.ok).toBe(false)
            expect(String(res?.error || "")).toMatch(/must be a non-empty string/i)
            expect(get(pendingMcpSteps)).toHaveLength(0)
            expect(get(projects).p1?.name).toBe("Sunday")
        }

        // Also rejected when sent directly via get_assistant_tool rawAction
        const rRaw: any = await triggerAction({
            action: "get_assistant_tool",
            rawAction: "delete_project",
            args: { id: ["p1"], name: "old draft" },
            aiRole: "holder"
        } as any)
        expect(rRaw?.ok).toBe(false)
        expect(get(pendingMcpSteps)).toHaveLength(0)
        expect(get(projects).p1?.name).toBe("Sunday")
    })
})
