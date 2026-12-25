import { readFileSync } from "node:fs"
import { get } from "svelte/store"
import { describe, expect, it, vi } from "vitest"
import { parseReleaseNotes } from "../../electron/updateLogic"
import { Main } from "../../types/IPC/Main"
import { ToMain } from "../../types/IPC/ToMain"

const s = vi.hoisted(() => ({ handlers: {} as any, sent: [] as any[] }) as any)
vi.mock("../IPC/main", () => ({ receiveToMain: (id: string, fn: any) => (s.handlers[id] = fn), sendMain: (id: string, value: any) => s.sent.push([id, value]) }))
vi.mock("../stores", async () => {
    const { writable } = await import("svelte/store")
    return Object.assign(s, { activePopup: writable(null), alertMessage: writable(""), outputDisplay: writable(false), outputs: writable({}) })
})
vi.mock("../components/helpers/output", () => ({ isOutCleared: () => true }))

const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8")

describe("update notice", () => {
    it("never opens a popup, closes when live, Later is remembered", async () => {
        const update = await import("./updateStatus")
        update.listenUpdateStatus()
        s.handlers[ToMain.UPDATE_OPEN_DIALOG]()
        expect(get(s.activePopup as any)).toBe(null)
        expect(get(update.updateNotice)).toBe(true)

        s.outputDisplay.set(true)
        expect(get(update.updateNotice)).toBe(false)
        s.outputDisplay.set(false)

        s.handlers[ToMain.UPDATE_OPEN_DIALOG]()
        s.sent.length = 0
        update.dismissUpdateNotice()
        expect(get(update.updateNotice)).toBe(false)
        expect(s.sent).toEqual([[Main.AUTO_UPDATE_ANSWERED, undefined]])
    })

    it("turns HTML release notes into plain text", () => {
        const github = '<p><strong>Full Changelog</strong>: <a class="commit-link" href="https://github.com/o/r/compare/a...b"><tt>a...b</tt></a></p>'
        expect(parseReleaseNotes(github)).toEqual([])
        expect(parseReleaseNotes("<h2>What's New</h2>\n<ul>\n<li>Fix &amp; polish</li><li>&lt;img onerror=x&gt;</li></ul>")).toEqual(["What's New", "Fix & polish", "<img onerror=x>"])
        expect(parseReleaseNotes("I <3 this")).toEqual(["I <3 this"])
    })

    it("renders notes as text and Update Now does not turn on automatic installs", () => {
        for (const file of ["../components/main/UpdateNotice.svelte", "../components/main/popups/Alert.svelte"]) {
            const src = read(file)
            expect(src, file).not.toMatch(/@html\s+note/)
            expect(src, file).not.toContain("AUTO_UPDATE_CONSENT")
        }
    })

    it("drawer labels re-translate when the language strings arrive", () => {
        const src = read("../components/drawer/MaterialDrawerTab.svelte")
        expect(src).toMatch(/\$: name = translateText\(label, \$dictionary\)/)
        expect(src).not.toContain("translateText(label)")
    })
})
