import { describe, expect, it } from "vitest"
import { goLiveAction } from "./goLive"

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
