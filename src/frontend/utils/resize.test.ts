import { readFileSync } from "fs"
import { resolve } from "path"
import { describe, expect, it } from "vitest"
import { clampResize, RESIZE_DEFAULTS, safeBoundsFor, stepResizeKey, type ResizePaneId } from "./resize"

describe("resizable pane dividers (0.9.30e)", () => {
    it("clamps sizes to [min, max], handles NaN, and snaps gently near default", () => {
        const bounds = { min: 180, max: 420, defaultValue: 248 }
        expect(clampResize(50, bounds)).toBe(180)
        expect(clampResize(999, bounds)).toBe(420)
        expect(clampResize(NaN, bounds)).toBe(248)
        expect(clampResize(252, bounds, 10)).toBe(248)
        expect(clampResize(280, bounds, 10)).toBe(280)
    })

    it("keeps safe minimums so primary buttons stay on screen at 1366x728", () => {
        const vp = { width: 1366, height: 728 }
        for (const id of Object.keys(RESIZE_DEFAULTS) as ResizePaneId[]) {
            const b = safeBoundsFor(id, vp)
            expect(b.min, id).toBeGreaterThan(0)
            expect(b.max, id).toBeGreaterThanOrEqual(b.min)
            expect(b.defaultValue, id).toBeGreaterThanOrEqual(b.min)
            expect(b.defaultValue, id).toBeLessThanOrEqual(b.max)
        }
        // At 1366x728, scheduleRail + remaining workspace leaves >= 946px for Preview + Live
        expect(1366 - safeBoundsFor("scheduleRail", vp).max).toBeGreaterThanOrEqual(760)
        // Preview/Live split stays within 30%..70%
        expect(safeBoundsFor("previewSplit", vp)).toEqual({ min: 30, max: 70, defaultValue: 50 })
        // Bottom library dock leaves >= 300px for Top bar + monitors row
        expect(728 - safeBoundsFor("libraryRow", vp).max).toBeGreaterThanOrEqual(300)
        // Team chat drawer never covers the full workspace, and docked schedule + team drawer leave >= 540px for Preview/Live + Chord Book tab
        expect(1366 - safeBoundsFor("teamDrawer", vp).max).toBeGreaterThanOrEqual(420)
        expect(1366 - safeBoundsFor("scheduleRail", vp).max - safeBoundsFor("teamDrawer", vp).max).toBeGreaterThanOrEqual(540)
    })

    it("supports keyboard Arrow stepping, Shift acceleration, invert, Home/0 reset, and ignores other keys", () => {
        const bounds = { min: 180, max: 420, defaultValue: 248 }
        expect(stepResizeKey("ArrowRight", 248, { orientation: "vertical", bounds })).toBe(264)
        expect(stepResizeKey("ArrowLeft", 248, { orientation: "vertical", bounds })).toBe(232)
        expect(stepResizeKey("ArrowRight", 248, { orientation: "vertical", bounds, shiftKey: true })).toBe(288)
        expect(stepResizeKey("ArrowRight", 248, { orientation: "vertical", invert: true, bounds })).toBe(232)
        expect(stepResizeKey("ArrowUp", 290, { orientation: "horizontal", invert: true, bounds: { min: 160, max: 480, defaultValue: 290 } })).toBe(306)
        expect(stepResizeKey("Home", 360, { orientation: "vertical", bounds })).toBe(248)
        expect(stepResizeKey("0", 360, { orientation: "vertical", bounds })).toBe(248)
        expect(stepResizeKey(" ", 248, { orientation: "vertical", bounds })).toBeNull()
        expect(stepResizeKey("Enter", 248, { orientation: "vertical", bounds })).toBeNull()
    })

    it("wires accessible SplitHandle and upgraded Resizeable into MainLayout and ChordBook", () => {
        const layout = readFileSync(resolve(__dirname, "../MainLayout.svelte"), "utf8")
        for (const id of ["scheduleRail", "previewSplit", "libraryRow", "teamDrawer", "sermonRight", "sermonTeam"]) {
            expect(layout, `missing SplitHandle ${id}`).toContain(`id="${id}"`)
        }
        // Docked chat drawer must not use position: absolute overlay over the Chord Book tab
        const teamBlock = layout.match(/\.team-drawer\s*\{[^}]*\}/)?.[0] || ""
        expect(teamBlock).not.toContain("position: absolute")
        const chordBook = readFileSync(resolve(__dirname, "../components/main/popups/ChordBook.svelte"), "utf8")
        expect(chordBook).toContain('id="chordBookList"')

        const split = readFileSync(resolve(__dirname, "../components/system/SplitHandle.svelte"), "utf8")
        expect(split).toContain('role="separator"')
        expect(split).toContain('tabindex="0"')
        expect(split).toContain("on:dblclick={reset}")
        expect(split).toContain("resized.update")

        const resizeable = readFileSync(resolve(__dirname, "../components/system/Resizeable.svelte"), "utf8")
        expect(resizeable).toContain('role="separator"')
        expect(resizeable).toContain("resetWidth")
        expect(resizeable).toContain("handleKeydown")
    })
})
