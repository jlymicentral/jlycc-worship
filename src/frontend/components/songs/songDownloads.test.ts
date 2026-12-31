import { describe, expect, it } from "vitest"
import { fingerprint, isUntouched } from "./songDownloads"

// made-up song only
const song = (line = "lanterns on the quiet pier") => ({ name: "Mock Harbor", meta: { title: "Mock Harbor" }, slides: { a: { items: [{ lines: [{ text: [{ value: line }] }] }] } }, layouts: {}, media: {} })

describe("isUntouched", () => {
    it("trusts the mark of a download until the song is edited", () => {
        const marked = { ...song(), quickAccess: { downloaded: fingerprint(song()) } }
        expect(isUntouched(marked)).toBe(true)
        expect(isUntouched({ ...marked, ...song("changed words") })).toBe(false)
        // the pack copy must not overrule the mark
        expect(isUntouched({ ...marked, name: "My Harbor" }, [{ ...song(), name: "My Harbor" }])).toBe(false)
    })

    it("needs an equal pack copy for a song without a mark", () => {
        expect(isUntouched(song())).toBe(false)
        expect(isUntouched(song(), [song("other words")])).toBe(false)
        expect(isUntouched(song(), [song("other words"), song()])).toBe(true)
    })
})
