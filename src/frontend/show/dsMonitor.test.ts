import { describe, expect, it } from "vitest"
import { dsMonitorLayout } from "./dsMonitor"

describe("Band Monitor layout", () => {
    it("shows current and next with chords, and a clock, without overlap", () => {
        const items = Object.values(dsMonitorLayout().items)
        const lyrics = items.filter((a) => a.type === "slide_text")
        expect(lyrics.map((a) => [a.slideOffset || 0, a.chords?.enabled])).toEqual([
            [0, true],
            [1, true]
        ])
        expect(items.some((a) => a.type === "clock")).toBe(true)
        const spans = items.map((a) => [Number(/top:(\d+)/.exec(a.style)![1]), Number(/height:(\d+)/.exec(a.style)![1])]).sort((a, b) => a[0] - b[0])
        spans.reduce((end, [top, height]) => (expect(top).toBeGreaterThanOrEqual(end), top + height), 0)
        expect(spans.at(-1)![0] + spans.at(-1)![1]).toBeLessThanOrEqual(1080)
    })
})
