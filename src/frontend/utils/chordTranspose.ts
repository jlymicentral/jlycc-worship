// upstream PR #1551

// Standard chromatic scale with sharps
const SHARP_SCALE = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
// Standard chromatic scale with flats
const FLAT_SCALE = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"]

// Map for enharmonic equivalents
const ENHARMONIC: Record<string, string> = {
    Db: "C#",
    Eb: "D#",
    Gb: "F#",
    Ab: "G#",
    Bb: "A#",
    "C#": "Db",
    "D#": "Eb",
    "F#": "Gb",
    "G#": "Ab",
    "A#": "Bb"
}

function normalizeRoot(root: string, preferSharps: boolean): string {
    // Always convert to sharp or flat
    if (preferSharps && FLAT_SCALE.includes(root)) return ENHARMONIC[root] || root
    if (!preferSharps && SHARP_SCALE.includes(root)) return ENHARMONIC[root] || root
    return root
}

function transposeChord(chord: string, step: number, preferSharps = true): string {
    // Accept both ASCII and Unicode flat/sharp symbols (b, #, ♭, ♯)
    const match = chord.match(/^([A-G][b#♭♯]?)(.*)$/)
    if (!match) return chord
    // eslint-disable-next-line prefer-const
    let [, root, rest] = match
    // Normalize any unicode flat/sharp to ASCII so our scales/enharmonic map match
    root = root.replace(/♭/g, "b").replace(/♯/g, "#")
    // Normalize to sharp or flat
    root = normalizeRoot(root, preferSharps)
    const scale = preferSharps ? SHARP_SCALE : FLAT_SCALE
    let i = scale.indexOf(root)
    // If not found, try enharmonic equivalent
    if (i === -1 && ENHARMONIC[root]) {
        root = ENHARMONIC[root]
        i = scale.indexOf(root)
    }
    if (i === -1) return chord
    const newIndex = (i + step + 12) % 12
    return scale[newIndex] + rest
}

const FLAT_KEYS = new Set(["F", "Bb", "Eb", "Ab", "Db", "Gb", "Dm", "Gm", "Cm", "Fm", "Bbm", "Ebm"])

export function keyToSemitone(key: string): number {
    const match = (key || "").trim().match(/^([A-G][b#♭♯]?)(?:m|min|maj)?$/i)
    if (!match) return -1
    let root = match[1].charAt(0).toUpperCase() + match[1].slice(1).replace(/♭/g, "b").replace(/♯/g, "#")
    let i = SHARP_SCALE.indexOf(root)
    if (i === -1) i = FLAT_SCALE.indexOf(root)
    if (i === -1 && ENHARMONIC[root]) {
        root = ENHARMONIC[root]
        i = SHARP_SCALE.indexOf(root)
        if (i === -1) i = FLAT_SCALE.indexOf(root)
    }
    return i
}

export function getKeySemitoneStep(fromKey: string, toKey: string): number {
    const from = keyToSemitone(fromKey)
    const to = keyToSemitone(toKey)
    if (from === -1 || to === -1) return 0
    const raw = (to - from + 12) % 12
    // Shortest signed interval in [-6, +6]
    return raw > 6 ? raw - 12 : raw
}

export function prefersFlatsForKey(key: string): boolean {
    const normalized = (key || "").trim().replace(/♭/g, "b").replace(/♯/g, "#")
    return FLAT_KEYS.has(normalized)
}

function transposeSingleChord(chord: string, step: number, preferSharps = true): string {
    const wrapped = /^([|(]*)(.*?)([|)*.,;:]*)$/.exec(chord)
    if (!wrapped) return chord
    const [, lead, core, trail] = wrapped
    if (!core) return chord
    if (core.includes("/")) {
        const [main, bass] = core.split("/")
        return lead + transposeChord(main, step, preferSharps) + "/" + transposeChord(bass, step, preferSharps) + trail
    }
    return lead + transposeChord(core, step, preferSharps) + trail
}

export function transposeFullChord(chord: string, step: number, preferSharps = true): string {
    // Handles passing chords (G/B-C), barlines (|G), slash chords (Bm7/E), and trailing punctuation/symbols
    if (chord.includes("-")) {
        const parts = chord.split("-")
        if (parts.length === 2 && /^[|(]*[A-G]/.test(parts[1])) {
            return `${transposeSingleChord(parts[0], step, preferSharps)}-${transposeSingleChord(parts[1], step, preferSharps)}`
        }
    }
    return transposeSingleChord(chord, step, preferSharps)
}

export const CHORD_BRACKET_RE = /\[(\|?\(?[A-G][b#♭♯]?(?:maj|min|m|M|aug|dim|sus|add|no|△|Δ|ø|°|[b#♭♯]\d{1,2}|\d|\+|-|\(|\)|\/[A-G][b#♭♯]?|[A-G][b#♭♯]?)*[)*.,;:|]*)\]/g

export function isTransposableChord(token: string): boolean {
    if (!token || token.length > 20) return false
    const parts = token.replace(/^[|(]+|[|)*.,;:]+$/g, "").split(/-(?=[A-G])/)
    return parts.every((part) => {
        if (!/^[A-G]/.test(part)) return false
        const stripped = part.replace(/^[A-G][b#♭♯]?/, "").replace(/maj|min|aug|dim|sus|add|no/gi, "")
        return !/[a-z]{3,}/i.test(stripped)
    })
}

export function transposeText(text: string, step: number): string {
    // Prefer sharps when transposing up, flats when down
    const preferSharps = step >= 0
    return text.replace(CHORD_BRACKET_RE, (match, p1) => {
        if (!isTransposableChord(p1)) return match
        return "[" + transposeFullChord(p1, step, preferSharps) + "]"
    })
}
