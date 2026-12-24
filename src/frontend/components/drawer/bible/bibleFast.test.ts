import { get } from "svelte/store"
import { beforeEach, describe, expect, it, vi } from "vitest"

const played: any[] = []
vi.mock("./scripture", () => ({ playScripture: vi.fn(async () => void played.push(1)), loadJsonBible: vi.fn(async () => null) }))
vi.mock("../../helpers/historyHelpers", () => ({ setDrawerTabData: vi.fn() }))

import { activeScripture, openScripture, scriptures, special } from "../../../stores"
import { bibleFastEnter, bibleFastOpen, bibleFastQuery, bibleFastSelectTick, bibleFastShortcut, bibleFastStatus, bibleFastSubmit } from "./bibleFast"

beforeEach(() => {
    played.length = 0
    scriptures.set({ kjv: { name: "KJV" } } as any)
    special.set({} as any)
    openScripture.set(null as any)
    activeScripture.set({})
    bibleFastOpen.set(false)
    bibleFastQuery.set("")
})

describe("Ctrl+B box", () => {
    it("goes live by default, and preview-first when the setting is off", async () => {
        expect(await bibleFastEnter("john 3:16")).toBe(true)
        expect(played).toHaveLength(1)
        expect(get(activeScripture).reference).toMatchObject({ book: 43, chapters: [3], verses: [[16]] })

        special.set({ bibleFastLive: false } as any)
        expect(await bibleFastEnter("john 3:17")).toBe(true)
        expect(played).toHaveLength(1) // not played again
        expect(get(openScripture)).toMatchObject({ book: 43, chapter: 3, verses: [[17]], play: false })
    })

    it("Enter on a good reference shows it and closes the box with an empty query", async () => {
        bibleFastShortcut()
        bibleFastQuery.set("jn 3:16")
        expect(await bibleFastSubmit()).toBe(true)
        expect(played).toHaveLength(1)
        expect(get(bibleFastOpen)).toBe(false)
        expect(get(bibleFastQuery)).toBe("")
        expect(get(bibleFastStatus).error).toBe(false)
    })

    it("Enter on a bad reference keeps the box open with the text and an error", async () => {
        bibleFastShortcut()
        bibleFastQuery.set("zzz 3:1")
        expect(await bibleFastSubmit()).toBe(false)
        expect(get(bibleFastOpen)).toBe(true)
        expect(get(bibleFastQuery)).toBe("zzz 3:1")
        expect(get(bibleFastStatus).error).toBe(true)
        expect(played).toHaveLength(0)
    })

    it("with no Bible installed Enter does not pretend: error, box stays open", async () => {
        scriptures.set({} as any)
        bibleFastShortcut()
        bibleFastQuery.set("john 3:16")
        expect(await bibleFastSubmit()).toBe(false)
        expect(get(bibleFastOpen)).toBe(true)
        expect(get(bibleFastStatus).text).toMatch(/No Bible/)
    })

    it("reopening starts with an empty box, not the old text appended", async () => {
        bibleFastShortcut()
        bibleFastQuery.set("john 3:1")
        bibleFastOpen.set(false) // closed with Esc
        bibleFastShortcut()
        expect(get(bibleFastOpen)).toBe(true)
        expect(get(bibleFastQuery)).toBe("")
    })

    it("a second Ctrl+B does not close the box, it asks to select the text", () => {
        bibleFastShortcut()
        bibleFastQuery.set("jn 3")
        const tick = get(bibleFastSelectTick)
        bibleFastShortcut()
        expect(get(bibleFastOpen)).toBe(true)
        expect(get(bibleFastQuery)).toBe("jn 3")
        expect(get(bibleFastSelectTick)).toBe(tick + 1)
    })
})
