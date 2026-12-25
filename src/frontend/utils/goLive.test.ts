import { describe, expect, it } from "vitest"
import { goLiveAction, stepSlide } from "./goLive"

describe("the one Go Live button", () => {
    it("starts the selected song when the screen is clear or shows something else, otherwise advances", () => {
        const song = { id: "a" }
        expect(goLiveAction(song, "", true)).toBe("start")
        expect(goLiveAction(song, "b", false)).toBe("start")
        expect(goLiveAction(song, "a", false)).toBe("next")
        expect(goLiveAction({ id: "m", type: "video" }, "b", false)).toBe("next")
        expect(goLiveAction(null, "", true)).toBe("next")
    })
})

describe("previewing without sending", () => {
    it("sends the previewed slide while the preview is open", () => {
        const song = { id: "a" }
        expect(goLiveAction(song, "a", false, 2)).toBe("slide")
        expect(goLiveAction(song, "b", false, 0)).toBe("slide")
        expect(goLiveAction(song, "a", false, null)).toBe("next")
        expect(goLiveAction({ id: "m", type: "video" }, "", true, 1)).toBe("next")
    })

    it("steps inside the song", () => {
        expect(stepSlide(0, -1, 4)).toBe(0)
        expect(stepSlide(0, 1, 4)).toBe(1)
        expect(stepSlide(3, 1, 4)).toBe(3)
        expect(stepSlide(0, 1, 0)).toBe(0)
    })
})
