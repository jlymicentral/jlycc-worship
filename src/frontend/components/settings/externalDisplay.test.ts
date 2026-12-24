import { describe, expect, it } from "vitest"
import { pickExternalDisplay } from "./externalDisplay"

const screen = (id: number, x: number, extra: { internal?: boolean; primary?: boolean } = {}) => ({ id, ...extra, bounds: { x, y: 0, width: 1920, height: 1080 } })

describe("pickExternalDisplay", () => {
    it("desktop with two normal monitors: the projector is the one that is not primary", () => {
        expect(pickExternalDisplay([screen(1, 0, { primary: true }), screen(2, 1920, { primary: false })])?.id).toBe(2)
    })
    it("desktop where the projector is left of the primary monitor", () => {
        expect(pickExternalDisplay([screen(2, -1920, { primary: false }), screen(1, 0, { primary: true })])?.id).toBe(2)
    })
    it("laptop + projector: skips the laptop panel, takes the projector", () => {
        expect(pickExternalDisplay([screen(1, 0, { internal: true, primary: true }), screen(2, 1920, { primary: false })])?.id).toBe(2)
    })
    it("laptop panel is not primary (projector set as main): still never the laptop panel or the primary", () => {
        expect(pickExternalDisplay([screen(1, 0, { internal: true, primary: false }), screen(2, 1920, { primary: true })])).toBeNull()
    })
    it("two external monitors besides the primary: left-most of them", () => {
        expect(pickExternalDisplay([screen(1, 0, { primary: true }), screen(3, 3840, { primary: false }), screen(2, 1920, { primary: false })])?.id).toBe(2)
    })
    it("without a primary flag the display at 0,0 counts as primary", () => {
        expect(pickExternalDisplay([screen(1, 0), screen(2, 1920)])?.id).toBe(2)
    })
    it("returns null with one screen or no screens", () => {
        expect(pickExternalDisplay([screen(1, 0, { primary: true })])).toBeNull()
        expect(pickExternalDisplay([])).toBeNull()
    })
})
