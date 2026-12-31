import { drawerTabs } from "../values/tabs"

// "Label [Key]" is what TooltipManager highlights; works on translation keys too
export const keyTip = (title: string, key?: string) => (key ? `${title} [${key}]` : title)

const WIN_MODS: { [k: string]: string } = {
    ctrl: "Ctrl",
    control: "Ctrl",
    cmd: "Ctrl",
    alt: "Alt",
    option: "Alt",
    shift: "Shift",
    win: "Win",
    meta: "Win",
    super: "Win"
}

const MAC_MODS: { [k: string]: string } = {
    ctrl: "⌘",
    cmd: "⌘",
    meta: "⌘",
    super: "⌘",
    control: "⌃",
    alt: "⌥",
    option: "⌥",
    shift: "⇧"
}

const KEY_NAMES: { [k: string]: string } = {
    esc: "Esc",
    escape: "Esc",
    del: "Del",
    delete: "Del",
    space: "Space",
    enter: "Enter",
    tab: "Tab",
    backspace: "Backspace"
}

function formatSingleCombo(combo: string, mac: boolean): string {
    const trimmed = combo.trim()
    if (!trimmed) return ""

    const parts = trimmed.split(/\s*\+\s*/).filter(Boolean)
    const mods: string[] = []
    const keys: string[] = []

    for (const raw of parts) {
        const low = raw.toLowerCase()
        if (WIN_MODS[low]) {
            mods.push(mac ? MAC_MODS[low] : WIN_MODS[low])
        } else if (KEY_NAMES[low]) {
            keys.push(KEY_NAMES[low])
        } else if (/^f([1-9]|1[0-2])$/i.test(raw)) {
            keys.push(raw.toUpperCase())
        } else if (raw.length === 1 && /[a-z]/i.test(raw)) {
            keys.push(raw.toUpperCase())
        } else {
            keys.push(raw)
        }
    }

    if (mac) return [...mods, ...keys].join("")
    return [...mods, ...keys].join("+")
}

// ONE shared shortcut formatter: Ctrl/Alt/Shift/Win text on Windows/Linux, mac symbols only on macOS
export function formatShortcut(key: string, platform?: string): string {
    const mac = platform === "darwin"
    return key
        .split(" / ")
        .map((part) => formatSingleCombo(part, mac))
        .join(" / ")
}

export const keyLabel = (key: string, mac = false) => formatShortcut(key, mac ? "darwin" : "win32")

// Ctrl+1..8 open the library tabs in the order of drawerTabs
export function drawerTabKey(id: string) {
    const index = Object.keys(drawerTabs).indexOf(id)
    return index < 0 ? undefined : `Ctrl+${index + 1}`
}

// Alt+1..5 switch top pages in shortcuts.ts (when special.numberKeys is off)
const PAGE_KEYS: { [page: string]: string } = {
    show: "Alt+1",
    edit: "Alt+2",
    stage: "Alt+3",
    draw: "Alt+4",
    settings: "Alt+5"
}

export function pageTabKey(page: string, numberKeysForSlides = false) {
    return numberKeysForSlides ? undefined : PAGE_KEYS[page]
}
