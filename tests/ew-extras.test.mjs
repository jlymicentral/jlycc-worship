import assert from "node:assert/strict"
import test from "node:test"
import {
    MAX_RECENT_SCHEDULES,
    addRecentSchedule,
    buildSearchKey,
    buildStandaloneManifest,
    getTroubleshootingContent,
    normalizeRecentList,
    parseStandaloneManifest,
    rebuildSearchIndex
} from "../src/frontend/utils/ewExtrasCore.ts"

test("recent schedules list dedupes, orders newest first, and caps at 10", () => {
    let list = []
    for (let i = 1; i <= 12; i += 1) {
        list = addRecentSchedule(list, { id: `p${i}`, name: `Service ${i}` }, 1000 + i)
    }
    assert.equal(list.length, MAX_RECENT_SCHEDULES)
    assert.equal(list[0].id, "p12")

    // Re-adding p5 moves it to top without duplicating
    list = addRecentSchedule(list, { id: "p5", name: "Service 5 Updated" }, 2000)
    assert.equal(list.length, MAX_RECENT_SCHEDULES)
    assert.equal(list[0].id, "p5")
    assert.equal(list[0].name, "Service 5 Updated")
    assert.equal(normalizeRecentList(null).length, 0)
})

test("standalone schedule manifest roundtrip validates format and media list", () => {
    const manifest = buildStandaloneManifest(
        { id: "proj-1", name: "Sunday AM", shows: [{ id: "s1", name: "Amazing Grace", type: "show" }] },
        ["/media/bg.mp4", "/media/bg.mp4", ""],
        "2026-12-23T12:00:00.000Z"
    )
    assert.deepEqual(manifest.mediaFiles, ["/media/bg.mp4"])

    const parsed = parseStandaloneManifest(JSON.stringify(manifest))
    assert.equal(parsed.ok, true)
    assert.equal(parsed.manifest.project.name, "Sunday AM")
    assert.equal(parsed.manifest.project.shows.length, 1)

    assert.equal(parseStandaloneManifest("not-json").ok, false)
    assert.equal(parseStandaloneManifest(JSON.stringify({ format: "wrong", version: 1 })).ok, false)
    assert.equal(parseStandaloneManifest(JSON.stringify({ format: "my-worship-schedule", version: 1 })).ok, false)
})

test("rebuildSearchIndex normalizes titles and bodies", () => {
    const idx = rebuildSearchIndex({
        a: { name: "Amazing Grace!", quickAccess: { search: "How sweet the sound." } },
        b: { name: "10,000 Reasons" }
    })
    assert.equal(idx.a, "amazing grace how sweet the sound")
    assert.equal(idx.b, buildSearchKey("10,000 Reasons"))
})

test("troubleshooting logs contain My Worship guidance and zero FreeShow/EasyWorship branding", () => {
    for (const topic of ["video", "powerpoint", "autoreport", "general"]) {
        const res = getTroubleshootingContent(topic)
        assert.ok(res.title.length > 0)
        assert.ok(res.lines.length >= 3)
        const combined = `${res.title} ${res.lines.join(" ")}`
        assert.ok(!/freeshow|easyworship/i.test(combined), `Unexpected branding in topic ${topic}`)
    }
})
