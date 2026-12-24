#!/usr/bin/env node
// Replay a recorded transcript (jsonl lines {s,e,t}) through the real autopilot brain, with no audio and no app.
// Usage: node scripts/replay-transcript.mjs <transcript.jsonl> [--expected verses.json] [--songs songs.json] [--json]
//   songs.json = [{ "id": "...", "name": "...", "slides": ["line1\nline2", ...] }]
//   expected.json = [{ "s": seconds, "t": "text with the spoken reference" }]  (scored: hit within 15 s of s)
import fs from "node:fs"
import { createAutopilot, toDetectFn } from "../src/frontend/components/drawer/bible/autopilotCore.ts"
import { detectReferences } from "../src/frontend/components/drawer/bible/listenDetector.ts"

const WINDOW_SEC = 15

export function replay(lines, { songs = [], expected = [] } = {}) {
    const brain = createAutopilot({ detect: toDetectFn(detectReferences) })
    brain.setSongs(songs)
    const started = performance.now()
    const timeline = []
    for (const line of lines) timeline.push(...brain.ingest(line.t, line.s).map((e) => ({ ...e, text: line.t })))
    const ms = performance.now() - started

    // score: repeats of one reference within 60 s are ONE required hit (the debounce fires once);
    // a chapter alone ("Romans 13") is deliberately never fired, so it is listed apart, not scored
    const refOf = (text) => toDetectFn(detectReferences)(text)?.reference
    const all = expected.map((e) => ({ ...e, reference: refOf(e.t) })).filter((e) => e.reference)
    const chapterOnly = all.filter((e) => !e.reference.includes(":"))
    const wanted = []
    for (const e of all.filter((e) => e.reference.includes(":"))) if (!wanted.some((w) => w.reference === e.reference && e.s - w.s < 60)) wanted.push(e)
    const verses = timeline.filter((e) => e.kind === "verse")
    const found = wanted.filter((w) => verses.some((v) => v.reference === w.reference && Math.abs(v.at - w.s) <= WINDOW_SEC))
    const falsePositives = verses.filter((v) => !all.some((w) => w.reference === v.reference && Math.abs(v.at - w.s) <= 60))
    const uniqueWanted = new Set(wanted.map((w) => w.reference)).size
    return { chapterOnly, timeline, ms, lines: lines.length, wanted, found, verses, falsePositives, uniqueWanted }
}

export const mmss = (s) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}`

if (import.meta.url === `file://${process.argv[1]}`) {
    const args = process.argv.slice(2)
    const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null)
    const file = args.find((a) => !a.startsWith("--") && a !== flag("--expected") && a !== flag("--songs"))
    if (!file) {
        console.error("Usage: node scripts/replay-transcript.mjs <transcript.jsonl> [--expected verses.json] [--songs songs.json] [--json]")
        process.exit(2)
    }
    const lines = fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))
    const songs = flag("--songs") ? JSON.parse(fs.readFileSync(flag("--songs"), "utf8")) : []
    const expected = flag("--expected") ? JSON.parse(fs.readFileSync(flag("--expected"), "utf8")) : []
    const r = replay(lines, { songs, expected })
    if (args.includes("--json")) console.log(JSON.stringify({ lines: r.lines, ms: r.ms, events: r.timeline.length, found: r.found.length, wanted: r.wanted.length, falsePositives: r.falsePositives.length }))
    else {
        for (const e of r.timeline) console.log(`${mmss(e.at)}  ${e.kind.padEnd(5)} ${e.kind === "verse" ? e.reference : e.kind === "song" ? `${e.name} slide ${e.slide + 1}${e.switched ? " (new song)" : ""}` : ""}`)
        console.log(`\n${r.lines} lines in ${r.ms.toFixed(0)} ms, ${r.timeline.length} events`)
        if (expected.length) {
            console.log(`recall: ${r.found.length}/${r.wanted.length} spoken references hit within ${WINDOW_SEC}s (${r.uniqueWanted} distinct); ${r.chapterOnly.length} chapter-only mention(s) not fired on purpose`)
            console.log(`false positives: ${r.falsePositives.length}${r.falsePositives.map((v) => `\n  ${mmss(v.at)} ${v.reference}  "${v.text}"`).join("")}`)
            console.log(`precision: ${r.verses.length ? (((r.verses.length - r.falsePositives.length) / r.verses.length) * 100).toFixed(0) : 100}% of ${r.verses.length} verse events`)
        }
    }
}
