import { readFileSync } from "fs"
import { resolve } from "path"
import { describe, expect, it } from "vitest"
import { enterAction, resultKey } from "./enterAction"

describe("quick search Enter", () => {
    const song = { type: "show", id: "a" }
    it("previews first, goes live only on the same result", () => {
        expect(enterAction(song, "")).toBe("preview")
        expect(enterAction(song, resultKey(song))).toBe("live")
        expect(enterAction({ type: "show", id: "b" }, resultKey(song))).toBe("preview")
        expect(enterAction({ type: "bible", id: "x" }, resultKey(song))).toBe("preview")
    })
    it("leaves every other result as before", () => {
        expect(enterAction({ type: "popups", id: "about" }, "")).toBe("open")
    })
    it("prevents Scripture.svelte keydown from going live on QuickSearch first Enter (ROG fix)", () => {
        const scriptureSrc = readFileSync(resolve(__dirname, "../drawer/bible/Scripture.svelte"), "utf8")
        const keydownIdx = scriptureSrc.indexOf("function keydown(e: KeyboardEvent)")
        const enterIdx = scriptureSrc.indexOf('if (e.key === "Enter")', keydownIdx)
        const guardSlice = scriptureSrc.slice(keydownIdx, enterIdx)
        expect(guardSlice).toContain("e.defaultPrevented")
        expect(guardSlice).toContain("$quickSearchActive")
        expect(guardSlice).toContain('.closest?.(".quicksearch")')
    })
})
