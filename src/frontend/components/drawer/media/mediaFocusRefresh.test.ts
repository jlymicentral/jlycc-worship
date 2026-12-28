import { describe, expect, it } from "vitest"
import type { FileFolder } from "../../../../types/Main"
import type { Outputs } from "../../../../types/Output"
import { getFocusRefreshDepth, haveMediaFilesChanged, isOutputLive } from "./mediaFocusRefresh"

const file = (path: string, name: string, mtimeMs = 100, size = 10): FileFolder => ({
    isFolder: false,
    path,
    name,
    stats: { mtimeMs, size } as any
})

const folder = (path: string, name: string, files: string[]): FileFolder => ({
    isFolder: true,
    path,
    name,
    files
})

describe("mediaFocusRefresh", () => {
    it("treats output as live when display is on or an enabled output has active content", () => {
        expect(isOutputLive(false, {})).toBe(false)
        expect(isOutputLive(true, {})).toBe(true)

        const cleared: Outputs = {
            main: { enabled: true, active: true, out: { refresh: 1, scene: null, slide: null, background: null, overlays: [], effects: [] } } as any
        }
        expect(isOutputLive(false, cleared)).toBe(false)

        expect(isOutputLive(false, { main: { enabled: true, out: { slide: { id: "s1" } } } } as any)).toBe(true)
        expect(isOutputLive(false, { main: { enabled: true, out: { background: { path: "/a.mp4" } } } } as any)).toBe(true)
        expect(isOutputLive(false, { main: { enabled: true, out: { overlays: ["ov1"] } } } as any)).toBe(true)
        expect(isOutputLive(false, { main: { enabled: true, out: { effects: ["fx1"] } } } as any)).toBe(true)

        // Disabled or stage outputs do not block focus refresh
        expect(isOutputLive(false, { off: { enabled: false, out: { slide: { id: "s1" } } } } as any)).toBe(false)
        expect(isOutputLive(false, { stage: { enabled: true, stageOutput: "st1", out: { slide: { id: "s1" } } } } as any)).toBe(false)
    })

    it("detects unchanged vs changed media file lists regardless of order", () => {
        const a = file("/m/bg-001.jpg", "bg-001.jpg", 100, 50)
        const b = file("/m/bg-002.jpg", "bg-002.jpg", 200, 60)
        const dir = folder("/m", "m", ["/m/bg-001.jpg", "/m/bg-002.jpg"])

        expect(haveMediaFilesChanged([dir, a, b], [b, dir, a])).toBe(false)
        expect(haveMediaFilesChanged([dir, a, b], [folder("/m", "m", ["/m/bg-001.jpg"]), a])).toBe(true)
        expect(haveMediaFilesChanged([a], [a, b])).toBe(true)
        expect(haveMediaFilesChanged([a], [file("/m/bg-001.jpg", "bg-001.jpg", 101, 50)])).toBe(true)
        expect(haveMediaFilesChanged([a], [file("/m/bg-001.jpg", "bg-001.jpg", 100, 55)])).toBe(true)
    })

    it("preserves search depth on focus refresh", () => {
        expect(getFocusRefreshDepth("")).toBe(0)
        expect(getFocusRefreshDepth("a")).toBe(0)
        expect(getFocusRefreshDepth("bg")).toBe(5)
    })
})
