import { get } from "svelte/store"
import { beforeEach, describe, expect, it, vi } from "vitest"

const played: any[] = []
vi.mock("./scripture", () => ({ playScripture: vi.fn(async () => { if (slowShow) await new Promise((r) => setTimeout(r, slowShow)); played.push(1); return playOk }), ensureBundledBibles: vi.fn(async () => {}), loadJsonBible: vi.fn(async () => ({})) }))
let slowShow = 0
let playOk = true
vi.mock("../../helpers/historyHelpers", async () => {
    const { drawerTabsData } = await import("../../../stores")
    return { setDrawerTabData: vi.fn((tab: string, id: string) => drawerTabsData.update((a: any) => ({ ...a, [tab]: { ...(a[tab] || {}), activeSubTab: id } }))) }
})

import { activeScripture, drawerTabsData, openScripture, scriptures, special } from "../../../stores"
import { bibleFastCycleTranslation, bibleFastEnter, bibleFastOpen, bibleFastQuery, bibleFastSelectTick, bibleFastShortcut, bibleFastStatus, bibleFastStep, bibleFastSubmit } from "./bibleFast"

beforeEach(() => {
    played.length = 0
    slowShow = 0
    playOk = true
    drawerTabsData.set({} as any)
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

    it("Enter on a good reference shows it, keeps the box open and asks to select the text", async () => {
        bibleFastShortcut()
        bibleFastQuery.set("jn 3:16")
        const tick = get(bibleFastSelectTick)
        expect(await bibleFastSubmit()).toBe(true)
        expect(played).toHaveLength(1)
        expect(get(bibleFastOpen)).toBe(true)
        expect(get(bibleFastQuery)).toBe("jn 3:16")
        expect(get(bibleFastSelectTick)).toBe(tick + 1)
        expect(get(bibleFastStatus).error).toBe(false)
    })

    it("full flow: Ctrl+B, jn 3:16, Enter, ArrowRight = John 3:17, Tab = next translation, Esc", async () => {
        scriptures.set({ kjv: { name: "KJV" }, web: { name: "WEB" } } as any)
        const verseNow = () => get(activeScripture).reference?.verses?.[0]?.[0]
        const bibleNow = () => get(activeScripture).id
        bibleFastShortcut()
        expect(get(bibleFastOpen)).toBe(true)
        bibleFastQuery.set("jn 3:16")
        await bibleFastSubmit()
        expect([bibleNow(), verseNow()]).toEqual(["kjv", 16])
        await bibleFastStep(1) // ArrowRight
        expect([bibleNow(), verseNow()]).toEqual(["kjv", 17])
        await bibleFastCycleTranslation() // Tab: same verse, next translation
        expect([bibleNow(), verseNow()]).toEqual(["web", 17])
        await bibleFastStep(-1) // ArrowLeft
        expect([bibleNow(), verseNow()]).toEqual(["web", 16])
        expect(get(bibleFastOpen)).toBe(true) // still open for more stepping
        bibleFastOpen.set(false) // Esc
        expect(get(bibleFastOpen)).toBe(false)
    })

    it.each([["kjv", "api", "adb"], ["api", "kjv", "adb"], ["kjv", "adb", "api"]])("Tab cycles only the local Bibles: %s, %s, %s", async (...order) => {
        scriptures.set(Object.fromEntries(order.map((id) => [id, { name: id, api: id === "api" }])) as any)
        const seen: string[] = []
        for (let i = 0; i < 5; i++) {
            await bibleFastCycleTranslation()
            seen.push((get(drawerTabsData) as any).scripture.activeSubTab)
        }
        expect(seen).toEqual(["adb", "kjv", "adb", "kjv", "adb"])
    })

    it("Ctrl+B right after Enter, while the verse is still loading, never mixes old and new text", async () => {
        slowShow = 40
        bibleFastShortcut()
        bibleFastQuery.set("jn 3:15")
        const pending = bibleFastSubmit()
        bibleFastShortcut() // closes (box was open)
        bibleFastShortcut() // reopens: empty
        expect(get(bibleFastQuery)).toBe("")
        bibleFastQuery.set("jn 3:18") // typed while the first is still going
        await pending
        expect(get(bibleFastQuery)).toBe("jn 3:18")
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

    it("never fails silently: nothing reached the screen means an error and false", async () => {
        playOk = false
        bibleFastShortcut()
        bibleFastQuery.set("john 3:16")
        expect(await bibleFastSubmit()).toBe(false)
        expect(get(bibleFastStatus).error).toBe(true)
        expect(get(bibleFastStatus).text).toMatch(/Could not show on screen/)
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

    it("a second Ctrl+B closes the box", () => {
        bibleFastShortcut()
        bibleFastQuery.set("jn 3")
        bibleFastShortcut()
        expect(get(bibleFastOpen)).toBe(false)
    })
})
