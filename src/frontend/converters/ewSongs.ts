// Pure EasyWorship song reading (no app stores), so it can be unit tested with a real .db fixture.

export interface EwSong {
    key: string // stable per song, used to skip songs that were already imported
    title: string
    author: string
    copyright: string
    ccli: string
    notes: string
    slides: string[][] // lines per slide, a "Verse 1" style label can be the first line
}

const LABEL = /^(verse|chorus|pre[\s-]?chorus|bridge|intro|outro|ending|tag|refrain|interlude|instrumental|coda|prechorus)\s*\d*\s*:?$/i
export const looksLikeGroupLabel = (line: string) => LABEL.test(line.trim())

export function decodeString(input: string) {
    if (!input) return ""

    // 1. Unicode decoding: \u8217? or \u8217 followed by a replacement character
    // RTF uses signed 16-bit integers for \u, so we handle possible negative values too
    const unicodeRegex = /\\u(-?\d+)\??/g
    let decodedString = input.replace(unicodeRegex, (_match, number) => {
        let code = Number(number)
        if (code < 0) code += 65536
        return String.fromCodePoint(code)
    })

    // 2. Hex decoding: \'e5 (common for Latin1 characters in RTF)
    decodedString = decodedString.replace(/\\'([0-9a-fA-F]{2})/g, (_, hex) => {
        const byte = parseInt(hex, 16)
        // Try to use latin1 decoder if available, otherwise fallback to fromCharCode
        if (typeof TextDecoder !== "undefined") {
            try {
                return new TextDecoder("windows-1252").decode(Uint8Array.from([byte]))
            } catch (e) {
                return String.fromCharCode(byte)
            }
        }
        return String.fromCharCode(byte)
    })

    return decodedString
}

export function cleanRTFTags(text: string) {
    if (!text) return ""

    // 1. Decode unicode escapes BEFORE stripping tags
    let decoded = decodeString(text)

    // 2. Remove EasyWorship/RTF groups: {\* ... } or { ... }
    let cleaned = decoded
    let prev
    do {
        prev = cleaned
        cleaned = cleaned.replace(/\{[^{}]*\}/g, " ")
    } while (cleaned !== prev)

    // 3. Specifically target the smushed \fN\fntnamaut pattern before general command stripping
    // This catches \f1\fntnamaut where the backslash might be missing or combined
    cleaned = cleaned.replace(/\\f\d+\\fntnamaut/gi, " ")
    cleaned = cleaned.replace(/f\d+fntnamaut/gi, " ")
    cleaned = cleaned.replace(/\\fntnamaut/gi, " ")
    cleaned = cleaned.replace(/fntnamaut/gi, " ")

    // 4. Remove RTF control words: \f0, \pard, \plain, \sdfsauto, \cf1, etc.
    cleaned = cleaned.replace(/\\[a-z*]+[0-9-]*\s?/gi, " ")

    // 5. Remove any remaining stray braces
    cleaned = cleaned.replace(/[{}]/g, "")

    // 6. Clean up whitespace
    return cleaned.replace(/\s+/g, " ").trim()
}

// one slide per block; a new slide also starts at every label line (Verse 1, Chorus, ...) and at every blank paragraph
export function splitEwSlides(words: string, isLabel: (line: string) => boolean = looksLikeGroupLabel): string[][] {
    const newSlides: any[] = []
    let lines: any[] = []

    // EasyWorship RTF is structured as a series of {\pard ... \par} blocks.
    // However, some versions just use \par internally.

    // 1. First, check for {\pard ... \par} blocks
    const paragraphRegex = /\{\\pard([\s\S]*?)\\par\}/g
    let match
    let foundPardBlocks = false

    while ((match = paragraphRegex.exec(words)) !== null) {
        foundPardBlocks = true
        let block = match[1]

        if (block.includes("sdslidemarker")) {
            if (lines.length > 0) {
                newSlides.push(lines)
                lines = []
            }
            continue
        }

        const cleanedLine = cleanRTFTags(block)
        if (cleanedLine.length) {
            if (isLabel(cleanedLine) && lines.length > 0) {
                newSlides.push(lines)
                lines = []
            }
            lines.push(cleanedLine)
        } else if (lines.length > 0) {
            // a blank paragraph is the gap between two slides
            newSlides.push(lines)
            lines = []
        }
    }

    // 2. Fallback: If no wrapped {\pard...} blocks or it's a flatter structure
    if (!foundPardBlocks) {
        // Split by \par (ensuring it's not \pard or other commands starting with \par)
        const flatSegments = words.split(/\\par(?![a-z])/gi)
        flatSegments.forEach((segment) => {
            if (segment.includes("sdslidemarker")) {
                if (lines.length > 0) {
                    newSlides.push(lines)
                    lines = []
                }
                return
            }

            const cleaned = cleanRTFTags(segment)
            if (cleaned.length) {
                if (isLabel(cleaned) && lines.length > 0) {
                    newSlides.push(lines)
                    lines = []
                }
                lines.push(cleaned)
            } else if (lines.length > 0) {
                newSlides.push(lines)
                lines = []
            }
        })
    }

    if (lines.length) newSlides.push(lines)
    return newSlides
}

// joins Songs.db (title, author, ...) with SongWords.db (RTF text) and never throws on a bad row
export function readEwSongs(data: any[], isLabel: (line: string) => boolean = looksLikeGroupLabel): { songs: EwSong[]; failed: number } {
    const songsTable: any[] = data?.find((a: any) => a?.content?.song)?.content?.song || []
    const wordsTable: any[] = data?.find((a: any) => a?.content?.word)?.content?.word || []
    const byId = new Map<number, any>(songsTable.map((s) => [s.rowid, s]))

    const songs: EwSong[] = []
    const keys = new Set<string>() // the same song twice in one database is one show
    let failed = 0
    for (const row of wordsTable) {
        try {
            const song = byId.get(row.song_id)
            const slides = splitEwSlides(String(row?.words ?? ""), isLabel).filter((lines) => lines.some((l) => l.length))
            const title = String(song?.title ?? "").trim()
            // no title in Songs.db and almost no text = junk row, not a song
            const wordCount = slides.flat().join(" ").split(/\s+/).filter(Boolean).length
            if (!title && wordCount < 3) {
                failed++
                continue
            }
            const key = song?.song_uid || "ew_" + row.song_id
            if (keys.has(key)) continue
            keys.add(key)
            songs.push({
                key,
                title,
                author: String(song?.author ?? ""),
                copyright: String(song?.copyright ?? ""),
                ccli: String(song?.reference_number ?? ""),
                notes: String(song?.description ?? ""),
                slides
            })
        } catch {
            failed++
        }
    }
    return { songs, failed }
}
