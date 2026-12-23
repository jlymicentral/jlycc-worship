import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import {
    MAX_MARKS,
    addMark,
    deleteMark,
    emptyMarkData,
    formatMarkTime,
    nextMark,
    nextTime,
    normalizeMarkData,
    prevMark,
    sanitizeMarkName,
    setLoop,
    validateMarkInput
} from "../src/frontend/components/media/video/videoMarks.ts"

test("addMark sorts marks, clamps to duration, and enforces 200 cap", () => {
    let state = emptyMarkData()
    state = addMark(state, { time: 105, name: "Outro" }, 120).data
    state = addMark(state, { time: 18, name: "Intro" }, 120).data
    state = addMark(state, { time: 60, name: "Chorus" }, 120).data
    state = addMark(state, { time: 999, name: "Clamped" }, 120).data
    assert.deepEqual(
        state.marks.map((m) => m.time),
        [18, 60, 105, 120]
    )
    assert.equal(formatMarkTime(18), "0:18")
    assert.equal(formatMarkTime(60), "1:00")
    assert.equal(formatMarkTime(105), "1:45")

    let full = emptyMarkData()
    for (let i = 0; i < MAX_MARKS; i++) {
        const res = addMark(full, { time: i, name: `M${i}` }, 300)
        assert.equal(res.ok, true)
        full = res.data
    }
    const overflow = addMark(full, { time: 250, name: "TooMany" }, 300)
    assert.equal(overflow.ok, false)
})

test("nextMark, prevMark, and deleteMark navigate sorted marks", () => {
    let state = emptyMarkData()
    const m1 = addMark(state, { time: 18, name: "M1" }, 120)
    state = m1.data
    const m2 = addMark(state, { time: 60, name: "M2" }, 120)
    state = m2.data
    const m3 = addMark(state, { time: 105, name: "M3" }, 120)
    state = m3.data

    assert.equal(nextMark(state.marks, 0)?.time, 18)
    assert.equal(nextMark(state.marks, 18)?.time, 60)
    assert.equal(nextMark(state.marks, 105), null)
    assert.equal(prevMark(state.marks, 120)?.time, 105)
    assert.equal(prevMark(state.marks, 60)?.time, 18)
    assert.equal(prevMark(state.marks, 18), null)

    const del = deleteMark(state, m2.mark.id)
    assert.equal(del.ok, true)
    assert.deepEqual(
        del.data.marks.map((m) => m.time),
        [18, 105]
    )
})

test("setLoop rejects In >= Out and nextTime handles loop wrap with lead time", () => {
    const base = emptyMarkData()
    const bad = setLoop(base, { startTime: 20, endTime: 10, loopOn: true }, 120)
    assert.equal(bad.ok, false)

    const eq = setLoop(base, { startTime: 20, endTime: 20, loopOn: true }, 120)
    assert.equal(eq.ok, false)

    const ok = setLoop(base, { startTime: 10, endTime: 20, loopOn: true }, 120)
    assert.equal(ok.ok, true)
    assert.equal(nextTime(15, 10, 20, 120, true), null)
    assert.equal(nextTime(19.95, 10, 20, 120, true), 10)
    assert.equal(nextTime(19.95, 10, 20, 120, false), null)
    assert.equal(nextTime(NaN, 10, 20, 120, true), null)
    assert.equal(nextTime(10, 10, 20, 0, true), null)
})

test("validateMarkInput and normalizeMarkData sanitize invalid values", () => {
    assert.equal(validateMarkInput({ time: NaN }, 120).ok, false)
    assert.equal(validateMarkInput({ time: -5 }, 120).ok, false)
    assert.equal(validateMarkInput({ time: 130 }, 120).ok, false)
    assert.equal(validateMarkInput({ time: 10, name: "x".repeat(41) }, 120).ok, false)
    assert.equal(sanitizeMarkName("Intro\u0000\u0007"), "Intro")

    const norm = normalizeMarkData({ marks: [{ id: "a", time: 50, name: "A" }], fromTime: 30, toTime: 10, loopOn: true }, 120)
    assert.equal(norm.loopStart, 30)
    assert.equal(norm.loopEnd, null)
})

test("API actions expose video_mark_add, video_mark_jump, and video_mark_loop", () => {
    const api = readFileSync(new URL("../src/frontend/components/actions/api.ts", import.meta.url), "utf8")
    assert.match(api, /video_mark_add:/)
    assert.match(api, /video_mark_jump:/)
    assert.match(api, /video_mark_loop:/)
})
