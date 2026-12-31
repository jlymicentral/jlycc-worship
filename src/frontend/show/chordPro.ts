// ChordPro text into a song, and chords onto a song that already exists without touching its words.
import { uid } from "uid"
import { splitChords } from "./chordSheet"
import type { Show } from "../../types/Show"

export function chordProToSong(input: string) {
    const song = { title: "", author: "", key: "", tempo: "", time: "", lyrics: "" }
    const out: string[] = []
    let inTab = false
    for (const line of input.replace(/\r\n?/g, "\n").split("\n")) {
        const directive = /^\s*\{\s*([a-z_]+)\s*(?::\s*(.*?))?\s*\}\s*$/i.exec(line)
        if (!directive) {
            if (!inTab && !line.startsWith("#")) out.push(line.trimEnd())
            continue
        }
        const [, name, value = ""] = directive
        const tag = name.toLowerCase()
        if (tag === "sot" || tag === "start_of_tab") {
            inTab = true
            continue
        }
        if (tag === "eot" || tag === "end_of_tab") {
            inTab = false
            continue
        }
        if (inTab) continue
        if (tag === "title" || tag === "t") song.title = value
        else if (tag === "artist" || tag === "author" || tag === "composer") song.author ||= value
        else if (tag === "key" || tag === "tempo" || tag === "time") song[tag] = value
        else if (tag === "c" || tag === "comment") out.push("", `[${value}]`)
        else if (tag === "soc" || tag === "start_of_chorus") out.push("", "[Chorus]")
        else if (tag === "sov" || tag === "start_of_verse") out.push("", `[${value || "Verse"}]`)
        else if (tag === "sob" || tag === "start_of_bridge") out.push("", "[Bridge]")
    }
    song.lyrics = out
        .join("\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim()
    return song
}

const words = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "")

/** Puts chords on the lines whose words match, at the same letter. Words are never changed. */
export function addChords(input: Show, lyrics: string) {
    const known = new Map<string, ReturnType<typeof splitChords>>()
    for (const line of lyrics.split("\n")) {
        const split = splitChords(line)
        if (split.chords.length && words(split.text)) known.set(words(split.text), split)
    }

    const show: Show = JSON.parse(JSON.stringify(input))
    let added = 0
    for (const slide of Object.values(show.slides || {})) {
        for (const item of slide.items || []) {
            for (const line of item.lines || []) {
                const text = (line.text || []).map((a) => a.value).join("")
                const found = known.get(words(text))
                if (!found || line.chords?.length) continue
                line.chords = found.chords.map((chord) => {
                    // the same number of letters comes before it in this line as in the chart
                    let letters = words(found.text.slice(0, chord.pos)).length
                    let pos = 0
                    while (pos < text.length && letters > 0) if (words(text[pos++])) letters--
                    while (pos > 0 && pos < text.length && !words(text[pos])) pos++
                    return { id: uid(5), key: chord.key, pos }
                })
                added++
            }
        }
    }
    return { show, added }
}
