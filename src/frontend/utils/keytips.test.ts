import fs from "fs"
import path from "path"
import { describe, expect, it } from "vitest"
import { drawerTabs } from "../values/tabs"
import { drawerTabKey, keyLabel, keyTip, KEYS } from "./keytips"

const read = (file: string) => fs.readFileSync(path.join("src/frontend", file), "utf8")
const shortcuts = read("utils/shortcuts.ts")
const block = (name: string) => shortcuts.match(new RegExp(`const ${name} = \\{[\\s\\S]*?\\n\\}`))![0]

describe("keys shown in tooltips", () => {
    it("each one runs that action in the key handler", () => {
        const bound: { [key in keyof typeof KEYS]: [string, RegExp] } = {
            import: [block("ctrlKeys"), /\bi: .*activePopup\.set\("import"\)/],
            quickSearch: [read("components/quicksearch/QuickSearch.svelte"), /key === "g"[\s\S]{0,80}quickSearchActive\.set/],
            goLive: [block("previewShortcuts"), /" ": [\s\S]{0,300}OutputHelper\.advanceOutputs/],
            newShow: [block("shiftCtrlKeys"), /\bn: \(\) => activePopup\.set\("show"\)/],
            autopilotOff: [block("previewShortcuts"), /F9: \(\) => killAutopilot\(\)/],
            muteMain: [block("ctrlKeys"), /\bm: \(\) =>\s*audioChannelsData[\s\S]{0,120}main\.isMuted/]
        }
        for (const [action, [source, binding]] of Object.entries(bound)) expect(source, action).toMatch(binding)
        expect(Object.keys(bound)).toEqual(Object.keys(KEYS))
    })

    it("writes Ctrl as a caret and leaves other keys alone", () => {
        expect(["Ctrl+C", "Ctrl+Shift+N", "F6", "Esc", "Alt+Enter"].map((k) => keyLabel(k))).toEqual(["^C", "^Shift+N", "F6", "Esc", "Alt+Enter"])
        expect(keyLabel("Ctrl+C", true)).toBe("Cmd + C")
    })

    it("library tabs follow the Ctrl+number handler", () => {
        expect(shortcuts).toContain("drawerMenus[Number(e.key) - 1]")
        Object.keys(drawerTabs).forEach((id, i) => expect(drawerTabKey(id)).toBe(`Ctrl+${i + 1}`))
        expect(drawerTabKey("songs")).toBeUndefined()
        expect(keyTip("Media", drawerTabKey("media"))).toBe("Media [Ctrl+2]")
        expect(keyTip("Songs")).toBe("Songs")
    })

    // keys written straight into a title must be bound too
    it("no component names a key the app does not handle", () => {
        const plain = ["F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "Space", "Arrow Left", "Arrow Right", "esc", "Esc", "Enter", "Alt+Enter", "Ctrl+Enter", "Ctrl+Arrow Left", "Ctrl+Arrow Right", "Ctrl+Alt+I", "F9 = off"]
        // B, I, U are text formatting keys; G is quick search
        const ctrl = [...block("ctrlKeys").matchAll(/^ {4}"?([a-z?])"?:/gm)].map((m) => m[1].toUpperCase()).concat("B", "I", "U", "G", "L", "R")
        const shift = [...block("shiftCtrlKeys").matchAll(/^ {4}([a-z]):/gm)].map((m) => m[1].toUpperCase())
        const known = new Set([...plain, ...ctrl.map((k) => `Ctrl+${k}`), ...shift.map((k) => `Ctrl+Shift+${k}`)])

        const files = fs.readdirSync("src/frontend", { recursive: true }).map(String).filter((f) => f.endsWith(".svelte"))
        const shown = files.flatMap((f) => [...read(f).matchAll(/\[((?:Ctrl|Alt|Shift|F\d|Esc|esc|Enter|Space|Arrow)[^\]{}$]*)\]/g)].map((m) => `${m[1].trim()} (${f})`))
        expect(shown.length).toBeGreaterThan(20)
        expect(shown.filter((s) => !known.has(s.slice(0, s.lastIndexOf(" (")).trim()))).toEqual([])
    })
})
