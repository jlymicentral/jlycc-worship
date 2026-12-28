// Autopilot brain: pure code, no stores, no DOM. Feeds on transcript lines, says what to show.
// The Bible reference detector is passed in so this file also runs in plain node (replay script).
import type { ListenLanguage } from "./listenDetector"

export interface VerseHit {
    reference: string
    key: string
    confidence: number
    endVerse: number | null
}
export type DetectFn = (text: string) => VerseHit | null

export interface SongInput {
    id: string
    name: string
    slides: string[] // one string per slide, lines separated by \n
}

export type AutopilotEvent = { kind: "verse"; at: number; reference: string; key: string; confidence: number } | { kind: "song"; at: number; songId: string; name: string; slide: number; confidence: number; switched: boolean } | { kind: "clear"; at: number }

export interface AutopilotOptions {
    detect: DetectFn
    verseDedupeSec?: number // same reference inside this window fires once
    maxLagSec?: number // a line that arrives later than this after it was spoken is ignored
    songMinScore?: number // below this a lyric match is ignored (the screen stays put)
    songSwitchScore?: number // needed to jump to a different song
    songIdleClearSec?: number // following a song, then this long with no lyric match = clear
    // true (default): a reference counts as seen the moment it fires. The runtime sets false and calls commit()
    // only when the verse was really shown or suggested, so one that was blocked (fail-safe, pause) can fire again.
    autoCommit?: boolean
}

const STOP = new Set(["the", "and", "oh", "yeah", "hey", "ooh", "ah", "uh", "um", "a", "to", "of", "in", "is", "it"])

export function tokens(text: string): string[] {
    return text
        .toLowerCase()
        .replace(/[’']/g, "")
        .replace(/[^\p{L}\p{N}\s]/gu, " ")
        .split(/\s+/)
        .filter((t) => t.length > 1 && !STOP.has(t))
}

interface Line {
    song: number
    slide: number
    tokens: string[]
}

// lyric index: inverted index with idf, so common words ("you", "lord") count for little
export class SongIndex {
    private lines: Line[] = []
    private postings = new Map<string, number[]>()
    private idf = new Map<string, number>()
    songs: SongInput[]

    constructor(songs: SongInput[]) {
        this.songs = songs
        const df = new Map<string, number>()
        songs.forEach((song, si) =>
            song.slides.forEach((slide, sli) => {
                for (const raw of String(slide || "").split("\n")) {
                    const t = [...new Set(tokens(raw))]
                    if (t.length < 3) continue
                    const id = this.lines.push({ song: si, slide: sli, tokens: t }) - 1
                    for (const w of t) {
                        df.set(w, (df.get(w) || 0) + 1)
                        const list = this.postings.get(w)
                        if (list) list.push(id)
                        else this.postings.set(w, [id])
                    }
                }
            })
        )
        const n = Math.max(1, this.lines.length)
        for (const [w, d] of df) this.idf.set(w, Math.log(1 + n / d))
    }

    // best (song, slide) for the heard words; score = share of the lyric line's weight that was heard
    match(heard: string[], newest: string[] = heard, minTokens = 3): { song: number; slide: number; score: number; all: { song: number; slide: number; score: number }[] } | null {
        const q = new Set(heard)
        const seen = new Map<number, number>() // line -> matched weight
        const matchedCount = new Map<number, number>()
        for (const w of q) {
            const list = this.postings.get(w)
            if (!list) continue
            const weight = this.idf.get(w) || 0
            for (const id of list) {
                seen.set(id, (seen.get(id) || 0) + weight)
                matchedCount.set(id, (matchedCount.get(id) || 0) + 1)
            }
        }
        const scored: { song: number; slide: number; score: number }[] = []
        for (const [id, got] of seen) {
            if ((matchedCount.get(id) || 0) < minTokens) continue
            const line = this.lines[id]
            let total = 0
            for (const w of line.tokens) total += this.idf.get(w) || 0
            // the line must share words with the newest transcript line, so an old line can never match again from the window
            if (line.tokens.filter((w) => newest.includes(w)).length < 2) continue
            scored.push({ song: line.song, slide: line.slide, score: total ? got / total : 0 })
        }
        if (!scored.length) return null
        scored.sort((a, b) => b.score - a.score)
        return { ...scored[0], all: scored.slice(0, 8) }
    }
}

export function createAutopilot(options: AutopilotOptions) {
    const verseDedupeSec = options.verseDedupeSec ?? 60
    const maxLagSec = options.maxLagSec ?? 15
    const songMinScore = options.songMinScore ?? 0.6
    const songSwitchScore = options.songSwitchScore ?? 0.78
    const idleClear = options.songIdleClearSec ?? 60
    const autoCommit = options.autoCommit ?? true

    let index: SongIndex | null = null
    const lastVerseAt = new Map<string, number>()
    const recent: string[] = [] // last transcript lines, for lyric matching
    let current: { song: number; slide: number } | null = null
    let pending: { song: number; slide: number; count: number } | null = null
    let lastSongMatchAt = -Infinity
    let lastFollowAt = -Infinity // only a confirmed follow counts as "somebody is singing"

    function ingestSong(text: string, at: number): AutopilotEvent | null {
        if (!index) return null
        recent.push(text)
        if (recent.length > 3) recent.shift()
        // newest line alone first: older lines of the previous song must not outvote what is sung now
        let best: ReturnType<SongIndex["match"]> = null
        for (const take of [1, 2, 3]) {
            const found = index.match(tokens(recent.slice(-take).join(" ")).slice(-60), tokens(recent[recent.length - 1]))
            if (found && found.score >= songMinScore) {
                best = found
                break
            }
        }

        if (!best) {
            if (current && at - lastSongMatchAt > idleClear) {
                current = pending = null
                return { kind: "clear", at }
            }
            return null
        }

        // repeated lyrics (chorus): among near-equal matches in the followed song, take the nearest slide ahead
        let pick = best
        if (current) {
            const same = best.all.filter((c) => c.song === current!.song && c.score >= best.score - 0.05)
            const ahead = (s: number) => (s - current!.slide + 1000) % 1000
            if (same.length) pick = same.sort((a, b) => ahead(a.slide) - ahead(b.slide))[0]
        }
        lastSongMatchAt = at
        const name = index.songs[pick.song].name
        const songId = index.songs[pick.song].id

        if (!current) {
            // first song: the same place must match twice in a row, so one lucky line never starts a song
            if (pending && pending.song === pick.song && pending.slide === pick.slide) {
                current = { song: pick.song, slide: pick.slide }
                pending = null
                lastFollowAt = at
                return { kind: "song", at, songId, name, slide: pick.slide, confidence: pick.score, switched: true }
            }
            pending = { song: pick.song, slide: pick.slide, count: 1 }
            return null
        }

        if (pick.song === current.song) {
            if (pick.slide === current.slide) {
                lastFollowAt = at
                return (pending = null)
            }
            const confirmed = pending && pending.song === pick.song && pending.slide === pick.slide
            if (pick.score >= 0.72 || confirmed) {
                current.slide = pick.slide
                pending = null
                lastFollowAt = at
                return { kind: "song", at, songId, name, slide: pick.slide, confidence: pick.score, switched: false }
            }
            pending = { song: pick.song, slide: pick.slide, count: 1 }
            return null
        }

        // another song: needs a strong score twice in a row, so one odd line never flips the screen
        if (pick.score < songSwitchScore) return null
        if (pending && pending.song === pick.song) {
            current = { song: pick.song, slide: pick.slide }
            pending = null
            lastFollowAt = at
            return { kind: "song", at, songId, name, slide: pick.slide, confidence: pick.score, switched: true }
        }
        pending = { song: pick.song, slide: pick.slide, count: 1 }
        return null
    }

    return {
        setSongs(songs: SongInput[]) {
            index = songs.length ? new SongIndex(songs) : null
            current = pending = null
            recent.length = 0
        },
        // the verse was really shown or suggested: repeats of it are now ignored for the dedupe window
        commit(key: string, at: number) {
            lastVerseAt.set(key, at)
        },
        // the followed song was heard lately, so somebody is singing
        following(at: number) {
            return at - lastFollowAt <= idleClear
        },
        reset() {
            lastVerseAt.clear()
            recent.length = 0
            current = pending = null
            lastSongMatchAt = lastFollowAt = -Infinity
        },
        // tSec = when it was spoken, nowSec = when we got it (same in a replay)
        ingest(text: string, tSec: number, nowSec: number = tSec): AutopilotEvent[] {
            const clean = String(text || "").trim()
            if (!clean || nowSec - tSec > maxLagSec) return []
            const events: AutopilotEvent[] = []

            // ADDENDUM 6: Bible detection always has priority over song following
            const hit = options.detect(clean)
            // a chapter alone ("Romans 13") is not enough to put words on the screen
            if (hit && hit.endVerse !== null) {
                if (current && tSec - lastSongMatchAt > idleClear) {
                    current = pending = null
                    events.push({ kind: "clear", at: tSec })
                }
                const last = lastVerseAt.get(hit.key)
                if (last === undefined || tSec - last >= verseDedupeSec) {
                    events.push({ kind: "verse", at: tSec, reference: hit.reference, key: hit.key, confidence: hit.confidence })
                    if (autoCommit) lastVerseAt.set(hit.key, tSec)
                } else lastVerseAt.set(hit.key, tSec) // said again while it is still up: keep the window open
                return events
            }

            const song = ingestSong(clean, tSec)
            if (song) events.push(song)
            return events
        }
    }
}

// adapter for detectReferences() results
export function toDetectFn(detectReferences: (text: string, o: { threshold: number; language: ListenLanguage }) => { top: VerseHit | null; detected: boolean }, threshold = 0.65, language: () => ListenLanguage = () => "both"): DetectFn {
    return (text) => {
        const r = detectReferences(text, { threshold, language: language() })
        return r.detected ? r.top : null
    }
}
