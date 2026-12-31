import fs from "fs"
import path from "path"
import { describe, expect, it } from "vitest"
import { drawerTabs } from "../values/tabs"
import { ACTIONS, type ActionId } from "./keymap"
import { drawerTabKey, formatShortcut, keyLabel, keyTip, pageTabKey } from "./keytips"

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

    it("formats Ctrl/Alt/Shift/Win text on Windows/Linux and mac symbols only on macOS", () => {
        expect(["Ctrl+O", "Ctrl+Shift+Z", "Alt+F4", "Win+S", "F6", "esc"].map((k) => keyLabel(k, false))).toEqual(["Ctrl+O", "Ctrl+Shift+Z", "Alt+F4", "Win+S", "F6", "Esc"])
        expect(formatShortcut("Ctrl+O", "win32")).toBe("Ctrl+O")
        expect(formatShortcut("Ctrl+O", "linux")).toBe("Ctrl+O")
        expect(formatShortcut("Ctrl+O", "darwin")).toBe("⌘O")
        expect(formatShortcut("Ctrl+Shift+Z", "darwin")).toBe("⌘⇧Z")
        expect(formatShortcut("Alt+F4", "darwin")).toBe("⌥F4")
        expect(keyLabel("F6", true)).toBe("F6")
    })

    it("library tabs and page tabs follow their real handlers", () => {
        expect(shortcuts).toContain("drawerMenus[Number(e.key) - 1]")
        Object.keys(drawerTabs).forEach((id, i) => expect(drawerTabKey(id)).toBe(`Ctrl+${i + 1}`))
        expect(drawerTabKey("songs")).toBeUndefined()
        expect(keyTip("Media", drawerTabKey("media"))).toBe("Media [Ctrl+2]")
        expect(keyTip("Songs")).toBe("Songs")
        expect(pageTabKey("show", false)).toBe("Alt+1")
        expect(pageTabKey("edit", false)).toBe("Alt+2")
        expect(pageTabKey("stage", false)).toBe("Alt+3")
        expect(pageTabKey("draw", false)).toBe("Alt+4")
        expect(pageTabKey("settings", false)).toBe("Alt+5")
        expect(pageTabKey("show", true)).toBeUndefined()
    })

    it("Drawer has no duplicate bottom tab row", () => {
        const drawer = read("components/drawer/Drawer.svelte")
        expect(drawer).not.toContain("ew-tabs")
        expect(drawer).not.toContain('class="ew-tab"')
    })

    // keys written straight into a title must be bound, and at most two keys
    it("no component or menu names a key the app does not handle", () => {
        const files = fs.readdirSync("src/frontend", { recursive: true }).map(String).filter((f) => f.endsWith(".svelte") || f.endsWith("contextMenus.ts"))
        const shown = files.flatMap((f) => [...read(f).matchAll(/\[((?:Ctrl\+(?:Arrow Left|Arrow Right|Enter|\\\\|.)|F\d|Esc|esc|Enter|Space|Arrow Left|Arrow Right|Alt|Shift)[^\]"{}$]*)\]/g)].map((m) => `${m[1].replace("\\\\", "\\").split(" = ")[0]} (${f})`))
        const fixed = ["Alt+L", "Alt+B / F6", "Alt+C", "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "Space", "Arrow Left", "Arrow Right", "esc", "Esc", "Enter", "Ctrl+Enter", "Ctrl+Arrow Left", "Ctrl+Arrow Right", "Ctrl+B", "Ctrl+F", "Ctrl+I", "Ctrl+U", "Ctrl+R", "Ctrl+Y", "Ctrl+Z"]
        const known = new RegExp(`^(${[...fixed, ...Object.values(ACTIONS).map((a) => a.def)].filter(Boolean).map(escape).join("|")}) \\(`)
        expect(shown.length).toBeGreaterThan(20)
        expect(shown.filter((s) => !known.test(s))).toEqual([])
    })
})
