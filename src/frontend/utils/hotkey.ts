// The only way a letter or digit triggers anything: with Alt (Option on Mac).
// Ctrl+letter belongs to the remappable actions, and AltGr (reported as Ctrl+Alt) types characters.
type KeyPress = { key: string; code?: string; altKey?: boolean; ctrlKey?: boolean; metaKey?: boolean }

// the lower case letter or digit of an Alt press, or ""
export function hotkeyOf(e: KeyPress): string {
    if (!e.altKey || e.ctrlKey || e.metaKey) return ""
    if (/^[a-z0-9]$/i.test(e.key)) return e.key.toLowerCase()
    // Option on Mac and Shift+digit change `key`; the physical key still names it
    // shortcut: Mac AZERTY/QWERTZ letters are read by US position, use the layout map if someone needs it
    const physical = /^(?:Key|Digit|Numpad)([A-Z0-9])$/.exec(e.code || "")?.[1]
    if (physical) return physical.toLowerCase()
    return /^\p{L}$/u.test(e.key) ? e.key.toLowerCase() : ""
}

export const hotkeyLabel = (key: string) => (key ? `Alt+${key.toUpperCase()}` : "")
