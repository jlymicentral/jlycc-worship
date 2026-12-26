import fs from "fs"
import path from "path"
import { describe, expect, it } from "vitest"
import { drawerTabs } from "../values/tabs"
import { ACTIONS, type ActionId } from "./keymap"
import { drawerTabKey, keyLabel, keyTip } from "./keytips"

const read = (file: string) => fs.readFileSync(path.join("src/frontend", file), "utf8")
const shortcuts = read("utils/shortcuts.ts")
const block = (name: string) => shortcuts.match(new RegExp(`const ${name} = \\{[\\s\\S]*?\\n\\}`))![0]
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

// keys written in ctrlKeys: `s: ` or `"]": `
const ctrlHandlers = [...block("ctrlKeys").matchAll(/^ {4}("(?:\\.|[^"])+"|[a-z]):/gm)].map((m) => `Ctrl+${(m[1].startsWith('"') ? JSON.parse(m[1]) : m[1]).toUpperCase()}`)

describe("keys shown in tooltips", () => {
    it("every default key is handled", () => {
        const preview = block("previewShortcuts")
        for (const [id, action] of Object.entries(ACTIONS) as [ActionId, { def: string; click?: boolean }][]) {
            if (action.click) expect(read("components/main/Top.svelte") + read("components/main/NavTabs.svelte") + read("components/output/LiveTransport.svelte"), id).toContain(`data-action="${id}"`)
            else if (action.def === "Space") expect(preview).toContain('" ": (')
            else if (action.def.startsWith("F")) expect(preview + block("keys"), id).toMatch(new RegExp(`\\b${action.def}:`))
            else if (id === "quickSearch") expect(read("components/quicksearch/QuickSearch.svelte")).toMatch(/key === "g"/)
            else if (id === "lockOutput") expect(block("previewCtrlShortcuts")).toMatch(/\bl:/)
            else expect(ctrlHandlers, `${id} ${action.def}`).toContain(action.def)
        }
    })

    it("writes Ctrl as a caret and leaves other keys alone", () => {
        expect(["Ctrl+C", "F6", "Esc"].map((k) => keyLabel(k))).toEqual(["^C", "F6", "Esc"])
        expect(keyLabel("Ctrl+C", true)).toBe("Cmd + C")
    })

    it("library tabs follow the Ctrl+number handler", () => {
        expect(shortcuts).toContain("drawerMenus[Number(e.key) - 1]")
        Object.keys(drawerTabs).forEach((id, i) => expect(drawerTabKey(id)).toBe(`Ctrl+${i + 1}`))
        expect(drawerTabKey("songs")).toBeUndefined()
        expect(keyTip("Media", drawerTabKey("media"))).toBe("Media [Ctrl+2]")
        expect(keyTip("Songs")).toBe("Songs")
    })

    // keys written straight into a title must be bound, and at most two keys
    it("no component or menu names a key the app does not handle", () => {
        const files = fs.readdirSync("src/frontend", { recursive: true }).map(String).filter((f) => f.endsWith(".svelte") || f.endsWith("contextMenus.ts"))
        const shown = files.flatMap((f) => [...read(f).matchAll(/\[((?:Ctrl\+(?:Arrow Left|Arrow Right|Enter|\\\\|.)|F\d|Esc|esc|Enter|Space|Arrow Left|Arrow Right|Alt|Shift)[^\]"{}$]*)\]/g)].map((m) => `${m[1].replace("\\\\", "\\").split(" = ")[0]} (${f})`))
        const fixed = ["F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "Space", "Arrow Left", "Arrow Right", "esc", "Esc", "Enter", "Ctrl+Enter", "Ctrl+Arrow Left", "Ctrl+Arrow Right", "Ctrl+B", "Ctrl+F", "Ctrl+I", "Ctrl+U", "Ctrl+R"]
        const known = new RegExp(`^(${[...fixed, ...Object.values(ACTIONS).map((a) => a.def)].filter(Boolean).map(escape).join("|")}) \\(`)
        expect(shown.length).toBeGreaterThan(20)
        expect(shown.filter((s) => !known.test(s))).toEqual([])
    })
})
