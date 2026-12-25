import { describe, expect, it } from "vitest"
import { autoFireEnabled, autoFireSong, autoFireVerse, createPlayRequest, stillWanted } from "./autoFire"

const click = { ctrl: false, shift: false, alt: false, pointer: true }
const categories: any = { song: { icon: "song" }, presentation: { icon: "presentation" }, scripture: { icon: "scripture" } }
const song = { show: { category: "song" } as any, categories, liveShowId: "", id: "a" }

describe("Auto Fire on a lineup song", () => {
    const fire = (extra: any = {}) => autoFireSong({ on: true, locked: false }, click, { ...song, ...extra })

    it("fires a clicked song, only when switched on and unlocked", () => {
        expect(fire()).toBe(true)
        expect(fire({ show: { category: null } })).toBe(true)
        expect(autoFireSong({ on: false, locked: false }, click, song)).toBe(false)
        expect(autoFireSong({ on: true, locked: true }, click, song)).toBe(false)
    })

    it("never fires from the keyboard or a selection click", () => {
        for (const key of ["ctrl", "shift", "alt"]) expect(autoFireSong({ on: true, locked: false }, { ...click, [key]: true }, song)).toBe(false)
        expect(autoFireSong({ on: true, locked: false }, { ...click, pointer: false }, song)).toBe(false)
    })

    it("leaves other items alone, and a song already on screen where it is", () => {
        expect(fire({ show: { category: "presentation" } })).toBe(false)
        expect(fire({ show: { category: "scripture" } })).toBe(false)
        expect(fire({ show: undefined })).toBe(false)
        expect(fire({ liveShowId: "a" })).toBe(false)
    })
})

describe("Auto Fire on a Bible verse", () => {
    it("fires a plain mouse click when on and unlocked", () => {
        expect(autoFireVerse({ on: true, locked: false }, click)).toBe(true)
        expect(autoFireVerse({ on: false, locked: false }, click)).toBe(false)
        expect(autoFireVerse({ on: true, locked: true }, click)).toBe(false)
        expect(autoFireVerse({ on: true, locked: false }, { ...click, ctrl: true })).toBe(false)
        expect(autoFireVerse({ on: true, locked: false }, { ...click, shift: true })).toBe(false)
        expect(autoFireVerse({ on: true, locked: false }, { ...click, pointer: false })).toBe(false)
    })
})

describe("the Auto Fire switch", () => {
    it("is on until the operator turns it off, also after an upgrade", () => {
        expect(autoFireEnabled({})).toBe(true)
        expect(autoFireEnabled({ autoFire: true })).toBe(true)
        expect(autoFireEnabled({ autoFire: false })).toBe(false)
    })
})

describe("Auto Fire never sends by accident", () => {
    const setting = { on: true, locked: false }

    it("does not fire while a project template is being edited", () => {
        expect(autoFireSong(setting, click, { ...song, template: true })).toBe(false)
    })

    it("drops a song whose load finished after a lock, another click or the template editor", () => {
        const now = { locked: false, template: false, selected: { id: "a", index: 2 } }
        expect(stillWanted("a", 2, now)).toBe(true)
        expect(stillWanted("a", null, now)).toBe(true)
        expect(stillWanted("a", 2, { ...now, locked: true })).toBe(false)
        expect(stillWanted("a", 2, { ...now, template: true })).toBe(false)
        expect(stillWanted("a", 2, { ...now, selected: { id: "b", index: 3 } })).toBe(false)
        expect(stillWanted("a", 2, { ...now, selected: { id: "a", index: 5 } })).toBe(false) // same song, other place in the lineup
        expect(stillWanted("a", 2, { ...now, selected: null })).toBe(false)
    })

    it("plays a verse only for the navigation that asked, and only if it loaded", async () => {
        const request = createPlayRequest()
        request.ask(1, Promise.resolve(true))
        expect(request.take(1)).toBe(true)
        expect(request.take(1)).toBe(false) // once

        request.ask(2, Promise.resolve(true))
        expect(request.take(3)).toBe(false) // the operator browsed elsewhere meanwhile
        expect(request.take(2)).toBe(false)

        request.ask(4, Promise.resolve(false))
        await Promise.resolve()
        expect(request.take(4)).toBe(false)

        const slow = Promise.resolve(false)
        request.ask(5, slow)
        request.ask(6, Promise.resolve(true))
        await slow
        expect(request.take(6)).toBe(true) // an older failure does not cancel the newer request
    })
})
