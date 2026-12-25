import { writable } from "svelte/store"

// Remappable shortcuts. `def` is the key the existing handlers listen for: a remapped key is
// turned into it (route), so handlers, typing guards and tooltips keep one source.
// `click` actions have no handler: they press the toolbar button with the same data-action.
type Action = { label: string; def: string; click?: boolean }

export const ACTIONS = {
    blackout: { label: "Black screens", def: "F6" },
    failSafe: { label: "Fail-safe logo", def: "F8" },
    autopilotOff: { label: "Autopilot off", def: "F9" },
    clearBackground: { label: "Clear background", def: "F1" },
    clearSlide: { label: "Clear slide / Rename", def: "F2" },
    clearOverlays: { label: "Clear overlays", def: "F3" },
    clearAudio: { label: "Clear audio", def: "F4" },
    goLive: { label: "Go Live / Next slide", def: "Space" },
    advance: { label: "Start / Next", def: "F5" },
    acceptSuggestion: { label: "Show Autopilot suggestion", def: "F7" },
    logo: { label: "Logo", def: "Ctrl+P", click: true },
    alerts: { label: "Alerts", def: "Ctrl+9", click: true },
    listen: { label: "Listen", def: "Ctrl+'", click: true },
    chat: { label: "Chat and stage messages", def: "Ctrl+;", click: true },
    newProject: { label: "New project", def: "", click: true },
    remote: { label: "Remote settings", def: "", click: true },
    outputs: { label: "Live (output windows)", def: "Ctrl+O" },
    lockOutput: { label: "Lock output", def: "Ctrl+L" },
    save: { label: "Save", def: "Ctrl+S" },
    import: { label: "Open / Import", def: "Ctrl+I" },
    importClipboard: { label: "Import from clipboard", def: "Ctrl+]" },
    export: { label: "Export", def: "Ctrl+E" },
    quickSearch: { label: "Quick search", def: "Ctrl+G" },
    newItem: { label: "New (depends on selection)", def: "Ctrl+N" },
    newShow: { label: "New show", def: "Ctrl+K" },
    textEdit: { label: "Text edit", def: "Ctrl+J" },
    slideView: { label: "Change slide view", def: "Ctrl+," },
    focusMode: { label: "Focus mode", def: "Ctrl+`" },
    nextTimer: { label: "Next timer", def: "Ctrl+[" },
    splitSlide: { label: "Cut slide in half", def: "Ctrl+\\" },
    duplicate: { label: "Duplicate", def: "Ctrl+D" },
    history: { label: "History", def: "Ctrl+H" },
    muteMain: { label: "Mute main audio", def: "Ctrl+M" },
    togglePanels: { label: "Toggle panels", def: "Ctrl+T" },
    help: { label: "Shortcut list", def: "Ctrl+/" }
} satisfies { [id: string]: Action }

export type ActionId = keyof typeof ACTIONS
export type Keymap = { [id in ActionId]: string }
const IDS = Object.keys(ACTIONS) as ActionId[]

// set while the settings page is waiting for a key press
export const recordingShortcut = writable(false)

// text editing, window/close (OS), find/refresh, Ctrl+Space and Ctrl+. (advance / clear all), Ctrl+1-8 (library tabs)
const RESERVED = ["a", "b", "c", "f", "i", "q", "r", "u", "v", "w", "x", "y", "z", "1", "2", "3", "4", "5", "6", "7", "8", ".", " ", "f4"].map((k) => `Ctrl+${k.toUpperCase()}`)
// Ctrl+I is in that list for italics, but stays the Open / Import default. F11 is fullscreen.
export function isAllowed(combo: string) {
    if (/^(F([1-9]|10|12)|Space)$/.test(combo)) return true
    return /^Ctrl\+([A-Z0-9;,'[\]\\/`=-]|F([1-9]|1[0-2]))$/.test(combo) && !RESERVED.includes(combo)
}

// one key, or Ctrl (Cmd) + one key; anything longer is not a shortcut
export function comboOf(key: string, ctrl: boolean, shift: boolean, alt: boolean): string | null {
    if (alt || (ctrl && shift) || ["Control", "Meta", "Shift", "Alt"].includes(key)) return null
    const name = key === " " ? "Space" : key.length === 1 ? key.toUpperCase() : key
    return ctrl ? `Ctrl+${name}` : name
}

// a stored map is never trusted: bad entries and clashes fall back to the default
export function readKeymap(stored: unknown): Keymap {
    const source = stored && typeof stored === "object" ? (stored as { [id: string]: unknown }) : {}
    const map = {} as Keymap
    IDS.forEach((id) => {
        const value = source[id]
        map[id] = typeof value === "string" && isAllowed(value) ? value : ACTIONS[id].def
    })

    let reverted = true
    while (reverted) {
        reverted = false
        for (const id of IDS) {
            if (map[id] === ACTIONS[id].def || !IDS.some((other) => other !== id && map[other] === map[id])) continue
            map[id] = ACTIONS[id].def
            reverted = true
        }
    }
    return map
}

// why a key can't be given to an action, or "" when it can
export function refusal(map: Keymap, id: ActionId, combo: string) {
    if (combo !== ACTIONS[id].def && !isAllowed(combo)) return `${combo} is reserved. Use an F key or Ctrl + one key.`
    if (!combo) return ""
    const owner = IDS.find((other) => other !== id && map[other] === combo)
    return owner ? `${combo} is already used by ${ACTIONS[owner].label}.` : ""
}

// overrides only, so later default changes still reach the user
export function toStored(map: Keymap) {
    return Object.fromEntries(IDS.filter((id) => map[id] !== ACTIONS[id].def).map((id) => [id, map[id]]))
}

// the key now bound to whatever is written as `shown` in a title or menu
export function currentKey(shown: string, map: Keymap) {
    const id = IDS.find((a) => ACTIONS[a].def === shown)
    return id ? map[id] : shown
}

type Route = { do: "native" } | { do: "swallow" } | { do: "send"; combo: string } | { do: "click"; id: ActionId }

export function route(map: Keymap, combo: string, typing: boolean): Route {
    // single keys always reach a text field
    if (typing && !/^(Ctrl\+|F\d)/.test(combo)) return { do: "native" }

    const isDefault = IDS.some((a) => ACTIONS[a].def === combo)
    const id = IDS.find((a) => map[a] === combo)
    if (!id) return isDefault ? { do: "swallow" } : { do: "native" }

    const action: Action = ACTIONS[id]
    // a moved key's old handler must not fire behind the text field's back
    const leaveAlone: Route = isDefault ? { do: "swallow" } : { do: "native" }
    if (action.click) return typing ? leaveAlone : { do: "click", id }
    if (action.def === combo) return { do: "native" }
    // an F-key action moved to a Ctrl key must not start firing from inside a text field
    if (typing && combo.startsWith("Ctrl+") && !action.def.startsWith("Ctrl+")) return leaveAlone
    return { do: "send", combo: action.def }
}

// a key forwarded by a focused output window: the default key to act on, a toolbar action, or nothing
export function forwardedKey(map: Keymap, data: { key: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean }): { key: string } | { click: ActionId } | null {
    const combo = comboOf(data.key, !!(data.ctrlKey || data.metaKey), false, !!data.altKey)
    const result: Route = combo ? route(map, combo, false) : { do: "native" }
    if (result.do === "native") return { key: data.key }
    if (result.do === "click") return { click: result.id }
    if (result.do === "swallow" || result.combo.startsWith("Ctrl+")) return null
    return { key: result.combo === "Space" ? " " : result.combo }
}
