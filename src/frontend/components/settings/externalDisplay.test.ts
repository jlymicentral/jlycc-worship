import { describe, expect, it } from "vitest"
import { pickExternalDisplay } from "./externalDisplay"

const screen = (id: number, x: number, internal = false) => ({ id, internal, bounds: { x, y: 0, width: 1920, height: 1080 } })

describe("pickExternalDisplay", () => {
    it("skips the laptop panel and takes the left-most external screen", () => {
        expect(pickExternalDisplay([screen(1, 0, true), screen(3, 3840), screen(2, 1920)])?.id).toBe(2)
    })
    it("returns null with one internal screen or no screens", () => {
        expect(pickExternalDisplay([screen(1, 0, true)])).toBeNull()
        expect(pickExternalDisplay([])).toBeNull()
    })
    it("treats a desktop PC with one monitor (not marked internal) as the only screen", () => {
        expect(pickExternalDisplay([screen(1, 0)])?.id).toBe(1)
    })
})
