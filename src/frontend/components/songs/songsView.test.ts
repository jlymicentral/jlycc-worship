import { get } from "svelte/store"
import { describe, expect, it, vi } from "vitest"

const found = vi.hoisted(() => [] as ((value: any) => void)[])
vi.mock("../../utils/aiSong", () => ({ findOnWeb: () => new Promise((resolve) => found.push(resolve)) }))

import { makeSong, resetMakeSong, searchWeb } from "./songsView"

describe("Gumawa ng kanta state", () => {
    it("receives the search result even when the card is not on screen", async () => {
        makeSong.update((a) => ({ ...a, query: " harbor " }))
        const search = searchWeb()
        expect(get(makeSong).searching).toBe(true)
        found.pop()!({ draft: { name: "Harbor" } })
        await search
        expect(get(makeSong)).toMatchObject({ searching: false, query: " harbor ", draft: { name: "Harbor" } })
    })

    it("drops an answer that arrives after the form was reset", async () => {
        makeSong.update((a) => ({ ...a, query: "old" }))
        const search = searchWeb()
        resetMakeSong()
        found.pop()!({ draft: { name: "Old" } })
        await search
        expect(get(makeSong)).toMatchObject({ searching: false, draft: null, query: "" })
    })
})
