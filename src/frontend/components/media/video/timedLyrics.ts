// Lyrics on a video's time markers. A marker with `text` is a lyrics line; markers without it are untouched. Pure.
export interface Marker {
    name: string
    time: number
    text?: string // "" clears the screen
    end?: number
}

const tenth = (seconds: number) => Math.max(0, Math.round(seconds * 10) / 10)
const sorted = (markers: Marker[]) => markers.sort((a, b) => a.time - b.time)
const move = (marker: Marker, delta: number): Marker => ({ ...marker, time: tenth(marker.time + delta), ...(marker.end === undefined ? {} : { end: tenth(marker.end + delta) }) })

export const isLine = (marker: Marker) => typeof marker.text === "string"

/** What is on screen at this moment: the last lyrics line that started, so seeking and pausing need no state. */
export function lyricsAt(markers: Marker[] | undefined, seconds: number) {
    let current: Marker | undefined
    for (const marker of markers || []) if (isLine(marker) && marker.time <= seconds && (!current || marker.time >= current.time)) current = marker
    if (!current || (current.end !== undefined && seconds >= current.end)) return ""
    return current.text!.trim()
}

export const lyricLines = (pasted: string) =>
    pasted
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line && !/^\[[^\]]*\]$/.test(line))

/** One Space press: this line starts now. */
export function tapLine(markers: Marker[], seconds: number, text: string) {
    const time = tenth(seconds)
    return sorted([...markers.filter((a) => !isLine(a) || a.time !== time), { name: text, time, text }])
}

export function editLine(markers: Marker[], index: number, text: string) {
    return markers.map((a, i) => (i === index ? { ...a, text, name: a.name === a.text ? text : a.name } : a))
}

export const nudge = (markers: Marker[], index: number, delta: number) => sorted(markers.map((a, i) => (i === index ? move(a, delta) : a)))
export const shiftLines = (markers: Marker[], delta: number) => sorted(markers.map((a) => (isLine(a) ? move(a, delta) : a)))

const TIME = /(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/
function seconds(value: string) {
    const [, hours, minutes, secs, part] = TIME.exec(value)!
    return Number(hours || 0) * 3600 + Number(minutes) * 60 + Number(secs) + Number(`0.${part}`)
}

/** .srt or .vtt cues. */
export function parseTimedText(content: string): Marker[] {
    const cues = content.replace(/\r\n?/g, "\n").split(/\n{2,}/)
    return sorted(
        cues.flatMap((cue) => {
            const lines = cue.split("\n")
            const at = lines.findIndex((line) => line.includes("-->"))
            if (at < 0) return []
            const [from, to] = lines[at].split("-->")
            const text = lines
                .slice(at + 1)
                .map((line) => line.replace(/<[^>]*>|\{[^}]*\}/g, "").trim())
                .filter(Boolean)
                .join("\n")
            if (!TIME.test(from) || !TIME.test(to) || !text) return []
            return [{ name: text.split("\n")[0], time: tenth(seconds(from)), end: tenth(seconds(to)), text }]
        })
    )
}

/** Imported or re-tapped lines replace the old lines and keep the plain markers. */
export const replaceLines = (markers: Marker[], lines: Marker[]) => sorted([...markers.filter((a) => !isLine(a)), ...lines])

export const formatTime = (value: number) => `${Math.floor(value / 60)}:${(value % 60).toFixed(1).padStart(4, "0")}`
