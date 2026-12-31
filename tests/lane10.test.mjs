import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

import {
    MAX_REPORT_BYTES,
    sanitizeReportFilename,
    checkReportSize,
    escapeCsvCell,
    buildServiceSummaryReport,
    buildSongActivityReport,
    buildSongListReport
} from "../src/frontend/utils/reports.ts"
import { MAX_AI_IMPORT_BYTES, formatImportedSongText, parseAiSongImportJson } from "../src/frontend/utils/aiJsonImport.ts"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, "..")

test("sanitizeReportFilename strips paths, control chars, and enforces fallback", () => {
    assert.equal(sanitizeReportFilename("../../etc/passwd.csv"), "passwd.csv")
    assert.equal(sanitizeReportFilename("C:\\Windows\\System32\\report:1?.csv"), "report_1_.csv")
    assert.equal(sanitizeReportFilename(""), "my-worship-report.csv")
    assert.equal(sanitizeReportFilename("..."), "my-worship-report.csv")
})

test("checkReportSize enforces 10 MB cap", () => {
    assert.equal(checkReportSize("small,csv").ok, true)
    const big = "x".repeat(MAX_REPORT_BYTES + 1)
    assert.equal(checkReportSize(big).ok, false)
})

test("escapeCsvCell quotes commas/quotes and neutralizes formulas", () => {
    assert.equal(escapeCsvCell('Hello, "World"'), '"Hello, ""World"""')
    assert.equal(escapeCsvCell("=cmd|'/C calc'!A0"), "'=cmd|'/C calc'!A0")
    assert.equal(escapeCsvCell("Normal Title"), "Normal Title")
})

test("buildSongActivityReport aggregates songs shown per date", () => {
    const report = buildSongActivityReport([
        { name: "Amazing Grace", time: "2026-12-20T09:00:00Z" },
        { name: "Amazing Grace", time: "2026-12-20T10:30:00Z" },
        { name: "Rock of Ages", time: "2026-12-20T09:15:00Z" },
        { name: "Amazing Grace", time: "2026-12-13T09:00:00Z" }
    ])
    assert.deepEqual(report.rows, [
        ["2026-12-20", "Amazing Grace", "2"],
        ["2026-12-20", "Rock of Ages", "1"],
        ["2026-12-13", "Amazing Grace", "1"]
    ])
    assert.ok(report.csv.includes("Date,Song Title,Times Shown"))
})

test("buildServiceSummaryReport and buildSongListReport format rows cleanly", () => {
    const shows = {
        s1: { name: "Grace", category: "song", meta: { author: "Newton", copyright: "PD" } },
        s2: { name: "Welcome", category: "presentation", meta: {} }
    }
    const summary = buildServiceSummaryReport({ name: "Sunday AM", shows: [{ id: "s1", type: "show" }, { id: "s2", type: "show" }] }, shows)
    assert.equal(summary.rows.length, 2)
    assert.equal(summary.filename, "Sunday AM-summary.csv")

    const list = buildSongListReport(shows)
    assert.equal(list.rows.length, 1)
    assert.deepEqual(list.rows[0], ["Grace", "Newton", "PD", "song"])
})

test("parseAiSongImportJson validates songs offline and rejects bad/oversized input", () => {
    const single = parseAiSongImportJson(JSON.stringify({ title: "Holy", author: "JLYCC", slides: ["Verse 1", "Chorus"] }))
    assert.equal(single.ok, true)
    assert.equal(single.songs.length, 1)
    assert.equal(single.songs[0].slides.length, 2)

    const batch = parseAiSongImportJson(JSON.stringify([{ title: "A", lyrics: "Line 1\n\nLine 2" }]))
    assert.equal(batch.ok, true)
    assert.deepEqual(batch.songs[0].slides, ["Line 1", "Line 2"])

    assert.equal(parseAiSongImportJson("not json").ok, false)
    assert.equal(parseAiSongImportJson(JSON.stringify({ title: "No Slides" })).ok, false)
    assert.equal(parseAiSongImportJson("x".repeat(MAX_AI_IMPORT_BYTES + 1)).ok, false)
})

test("QR pairing, Reports menu, and offline AI dropzone are wired", () => {
    const conn = fs.readFileSync(path.join(ROOT, "src/frontend/components/settings/tabs/Connection.svelte"), "utf8")
    assert.ok(conn.includes("qrcode-generator"))
    assert.ok(conn.includes("Phone Pairing (QR)"))
    assert.ok(conn.includes("Tailscale"))

    const menu = fs.readFileSync(path.join(ROOT, "src/electron/utils/menuTemplate.ts"), "utf8")
    assert.ok(menu.includes('mc("report_summary")'))
    assert.ok(menu.includes('mc("report_activity")'))
    assert.ok(menu.includes('mc("report_songs")'))

    const smart = fs.readFileSync(path.join(ROOT, "src/frontend/ai/components/settings/SmartSettings.svelte"), "utf8")
    assert.ok(smart.includes("parseAiSongImportJson"))
    assert.ok(smart.includes("convertText"))
    assert.ok(smart.includes('category: "song"'))
    assert.ok(smart.includes("newToast"))
    assert.equal(smart.includes("fetch("), false)
})

test("formatImportedSongText roundtrips parsed songs into FreeShow plain-text sections", () => {
    const sample = JSON.stringify({
        songs: [
            { title: "Song One", author: "Author A", copyright: "2026 Church", slides: ["Verse 1 line 1", "Chorus line 1"] },
            { title: "Song Two", slides: ["Bridge line 1"] }
        ]
    })
    const parsed = parseAiSongImportJson(sample)
    assert.equal(parsed.ok, true)
    assert.equal(parsed.songs.length, 2)

    const formatted1 = formatImportedSongText(parsed.songs[0])
    assert.ok(formatted1.includes("Author=Author A"))
    assert.ok(formatted1.includes("Copyright=2026 Church"))
    assert.ok(formatted1.includes("Verse 1 line 1\n\nChorus line 1"))

    const formatted2 = formatImportedSongText(parsed.songs[1])
    assert.equal(formatted2, "Bridge line 1")
})
