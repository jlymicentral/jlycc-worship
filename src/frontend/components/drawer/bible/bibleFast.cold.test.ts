import { get } from "svelte/store"
import { beforeEach, describe, expect, it, vi } from "vitest"

// Cold start: Bible subtab unset, nothing preloaded. The stand-ins behave like the real code:
// playScripture needs the subtab, the chosen verse and a loaded Bible at the moment it runs, else it shows nothing.
const loaded = new Set<string>()
const out = vi.hoisted(() => ({ slide: null as null | string }))
vi.mock("./scripture", async () => {
    const { get } = await import("svelte/store")
    const stores = await import("../../../stores")
    return {
        ensureBundledBibles: vi.fn(async () => {
            if (Object.values(get(stores.scriptures)).some((a: any) => !a.api)) return
            stores.scriptures.set({ kjv: { name: "King James Version" } } as any) // what the app does with the Bibles that ship inside it
        }), loadJsonBible: vi.fn(async (id: string) => (loaded.add(id), {})),
        playScripture: vi.fn(async () => {
            const tab = get(stores.drawerTabsData).scripture?.activeSubTab || ""
            const verse = get(stores.activeScripture).reference?.verses?.[0]?.[0]
            if (!tab || !loaded.has(tab) || verse === undefined) return false
            out.slide = `${tab}:${verse}`
            return true
        })
    }
})
vi.mock("../../helpers/historyHelpers", async () => {
    const { drawerTabsData } = await import("../../../stores")
    return { setDrawerTabData: (tab: string, id: string) => drawerTabsData.update((a: any) => ({ ...a, [tab]: { enabled: true, activeSubTab: id } })) }
})

import { activeScripture, drawerTabsData, scriptures, special } from "../../../stores"
import { bibleFastEnter, bibleFastStatus } from "./bibleFast"

beforeEach(() => {
    loaded.clear()
    out.slide = null
    drawerTabsData.set({} as any)
    activeScripture.set({})
    special.set({} as any)
    scriptures.set({ kjv: { name: "King James" } } as any)
})

describe("Ctrl+B on a cold start", () => {
    it("loads the Bible, sets the subtab and reaches the output on the very first Enter", async () => {
        expect(await bibleFastEnter("jn 3:16")).toBe(true)
        expect(out.slide).toBe("kjv:16")
        expect(get(bibleFastStatus).error).toBe(false)
    })

    it("no Bible at all (fresh install): the bundled one is registered and the first Enter shows the verse", async () => {
        scriptures.set({})
        expect(await bibleFastEnter("jn 3:16")).toBe(true)
        expect(Object.keys(get(scriptures))).toEqual(["kjv"])
        expect(out.slide).toBe("kjv:16")
    })

    it("only an online (api) entry counts as no Bible", async () => {
        scriptures.set({ old: { name: "Online", api: true } } as any)
        expect(await bibleFastEnter("jn 3:16")).toBe(true)
        expect(out.slide).toBe("kjv:16")
    })

    it("a collection loads its first version", async () => {
        scriptures.set({ combo: { name: "Combo", collection: { versions: ["kjv"] } } } as any)
        await bibleFastEnter("jn 3:16")
        expect([...loaded]).toEqual(["kjv"]) // the stand-in only checks the chosen tab, the point is what was loaded
    })

    it("a Bible that cannot be loaded is an error, not silence", async () => {
        const { loadJsonBible } = await import("./scripture")
        ;(loadJsonBible as any).mockResolvedValueOnce(null)
        expect(await bibleFastEnter("jn 3:16")).toBe(false)
        expect(get(bibleFastStatus).text).toMatch(/Could not load the Bible/)
        expect(out.slide).toBeNull()
    })
})
