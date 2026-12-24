// Pure video marks & loop range helpers (ported from My Worship src/core/video-marks.js).
// Persisted on My Worship's existing `$media[path]` metadata (no new DB).

export const MAX_MARKS = 200
export const MAX_MARK_NAME = 40
export const SEEK_LEAD_SEC = 0.08
export const MARK_EPSILON_SEC = 0.05

export interface VideoMark {
    id: string
    time: number
    name: string
}

export interface VideoMarkData {
    marks: VideoMark[]
    loopStart: number | null
    loopEnd: number | null
    loopOn: boolean
    startOffset: number | null
}

function makeMarkId(): string {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        return `mk-${crypto.randomUUID().slice(0, 8)}`
    }
    return `mk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

export function sanitizeMarkName(rawName: unknown, fallback = "Mark"): string {
    const cleaned = String(rawName === undefined || rawName === null ? "" : rawName)
        .replace(/[\u0000-\u001f\u007f]/g, "")
        .trim()
    if (!cleaned) return String(fallback).slice(0, MAX_MARK_NAME)
    return cleaned.slice(0, MAX_MARK_NAME)
}

export function clampTime(time: unknown, duration = 0): number {
    const t = Number(time)
    if (!Number.isFinite(t)) return 0
    const nonNeg = Math.max(0, t)
    const d = Number(duration)
    if (Number.isFinite(d) && d > 0) return Math.min(d, nonNeg)
    return nonNeg
}

export function roundTime(t: number): number {
    return Math.round(Number(t) * 1000) / 1000
}

export function formatMarkTime(seconds: unknown): string {
    const s = Math.max(0, Math.floor(Number(seconds) || 0))
    const mins = Math.floor(s / 60)
    const secs = s % 60
    return `${mins}:${String(secs).padStart(2, "0")}`
}

export function validateMarkInput(
    input: any,
    duration = 0
): { ok: true; value: { time: number; name: string } } | { ok: false; error: string } {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
        return { ok: false, error: "Mark payload must be an object." }
    }
    const time = Number(input.time)
    if (!Number.isFinite(time)) return { ok: false, error: "Mark time must be a finite number." }
    if (time < 0) return { ok: false, error: "Mark time must be >= 0." }
    const dur = Number(duration)
    if (Number.isFinite(dur) && dur > 0 && time > dur) {
        return { ok: false, error: `Mark time (${time}) exceeds video duration (${dur}).` }
    }
    if (input.name !== undefined && input.name !== null) {
        if (typeof input.name !== "string") return { ok: false, error: "Mark name must be a string." }
        if (input.name.trim().length > MAX_MARK_NAME) {
            return { ok: false, error: `Mark name must be <= ${MAX_MARK_NAME} characters.` }
        }
    }
    return {
        ok: true,
        value: {
            time: roundTime(time),
            name: input.name !== undefined && input.name !== null ? sanitizeMarkName(input.name, "") : ""
        }
    }
}

export function sortMarks(marks: VideoMark[]): VideoMark[] {
    return [...marks].sort((a, b) => (a.time !== b.time ? a.time - b.time : String(a.id).localeCompare(String(b.id))))
}

export function emptyMarkData(): VideoMarkData {
    return { marks: [], loopStart: null, loopEnd: null, loopOn: false, startOffset: null }
}

export function normalizeMarkData(raw: any, duration = 0): VideoMarkData {
    const src = raw && typeof raw === "object" ? raw : {}
    const rawMarks = Array.isArray(src.marks) ? src.marks : []
    const marks: VideoMark[] = []
    const seenIds = new Set<string>()

    for (let i = 0; i < rawMarks.length && marks.length < MAX_MARKS; i += 1) {
        const m = rawMarks[i]
        if (!m || typeof m !== "object") continue
        const t = Number(m.time)
        if (!Number.isFinite(t)) continue
        let id = typeof m.id === "string" && m.id.trim() ? m.id.trim().slice(0, 64) : makeMarkId()
        while (seenIds.has(id)) id = makeMarkId()
        seenIds.add(id)
        marks.push({
            id,
            time: roundTime(clampTime(t, duration)),
            name: sanitizeMarkName(m.name, `Mark ${marks.length + 1}`)
        })
    }

    const sorted = sortMarks(marks)
    const rawStart = src.loopStart ?? src.fromTime
    const rawEnd = src.loopEnd ?? src.toTime
    const loopStart = rawStart !== null && rawStart !== undefined && Number.isFinite(Number(rawStart)) ? roundTime(clampTime(rawStart, duration)) : null
    let loopEnd = rawEnd !== null && rawEnd !== undefined && Number.isFinite(Number(rawEnd)) ? roundTime(clampTime(rawEnd, duration)) : null
    if (loopStart !== null && loopEnd !== null && loopEnd <= loopStart) {
        loopEnd = null
    }
    const startOffset =
        src.startOffset !== null && src.startOffset !== undefined && Number.isFinite(Number(src.startOffset))
            ? roundTime(clampTime(src.startOffset, duration))
            : null

    return {
        marks: sorted,
        loopStart,
        loopEnd,
        loopOn: Boolean(src.loopOn),
        startOffset
    }
}

export function addMark(
    data: Partial<VideoMarkData>,
    input: { time?: unknown; name?: unknown; id?: string } = {},
    duration = 0
): { ok: boolean; mark?: VideoMark; error?: string; data: VideoMarkData } {
    const base = normalizeMarkData(data, duration)
    if (base.marks.length >= MAX_MARKS) {
        return { ok: false, error: `Maximum of ${MAX_MARKS} marks reached.`, data: base }
    }
    const t = Number(input.time)
    if (!Number.isFinite(t)) return { ok: false, error: "Mark time must be a finite number.", data: base }
    const mark: VideoMark = {
        id: typeof input.id === "string" && input.id.trim() ? input.id.trim().slice(0, 64) : makeMarkId(),
        time: roundTime(clampTime(t, duration)),
        name: sanitizeMarkName(input.name, `Mark ${base.marks.length + 1}`)
    }
    return { ok: true, mark, data: { ...base, marks: sortMarks([...base.marks, mark]) } }
}

export function deleteMark(data: Partial<VideoMarkData>, id: string): { ok: boolean; error?: string; data: VideoMarkData } {
    const base = normalizeMarkData(data)
    if (!base.marks.some((m) => m.id === id)) return { ok: false, error: "Mark not found.", data: base }
    return { ok: true, data: { ...base, marks: base.marks.filter((m) => m.id !== id) } }
}

export function nextMark(marks: VideoMark[], currentTime: number): VideoMark | null {
    if (!Array.isArray(marks) || marks.length === 0) return null
    const cur = Number.isFinite(Number(currentTime)) ? Number(currentTime) : 0
    for (const m of sortMarks(marks)) {
        if (m.time > cur + MARK_EPSILON_SEC) return m
    }
    return null
}

export function prevMark(marks: VideoMark[], currentTime: number): VideoMark | null {
    if (!Array.isArray(marks) || marks.length === 0) return null
    const cur = Number.isFinite(Number(currentTime)) ? Number(currentTime) : 0
    const sorted = sortMarks(marks)
    for (let i = sorted.length - 1; i >= 0; i -= 1) {
        if (sorted[i].time < cur - MARK_EPSILON_SEC) return sorted[i]
    }
    return null
}

export function setLoop(
    data: Partial<VideoMarkData>,
    input: { startTime?: number | null; endTime?: number | null; loopOn?: boolean; startOffset?: number | null } = {},
    duration = 0
): { ok: boolean; error?: string; data: VideoMarkData } {
    const base = normalizeMarkData(data, duration)
    let loopStart = base.loopStart
    let loopEnd = base.loopEnd
    if (input.startTime === null) loopStart = null
    else if (input.startTime !== undefined) {
        const n = Number(input.startTime)
        if (!Number.isFinite(n) || n < 0) return { ok: false, error: "Loop start must be >= 0.", data: base }
        loopStart = roundTime(clampTime(n, duration))
    }
    if (input.endTime === null) loopEnd = null
    else if (input.endTime !== undefined) {
        const n = Number(input.endTime)
        if (!Number.isFinite(n) || n < 0) return { ok: false, error: "Loop end must be >= 0.", data: base }
        loopEnd = roundTime(clampTime(n, duration))
    }
    if (loopStart !== null && loopEnd !== null && loopEnd <= loopStart) {
        return { ok: false, error: "Loop end must be greater than loop start.", data: base }
    }
    let startOffset = base.startOffset
    if (input.startOffset === null) startOffset = null
    else if (input.startOffset !== undefined) {
        const n = Number(input.startOffset)
        if (!Number.isFinite(n) || n < 0) return { ok: false, error: "startOffset must be >= 0.", data: base }
        startOffset = roundTime(clampTime(n, duration))
    }
    const loopOn = typeof input.loopOn === "boolean" ? input.loopOn : base.loopOn
    return { ok: true, data: { ...base, loopStart, loopEnd, loopOn, startOffset } }
}

/** Returns the target seek time when playback hits the loop end (with lead to avoid flash), or null. */
export function nextTime(
    current: number,
    start: number | null | undefined,
    end: number | null | undefined,
    duration: number,
    loopOn: boolean,
    leadSec = SEEK_LEAD_SEC
): number | null {
    if (!loopOn) return null
    const dur = Number(duration)
    const cur = Number(current)
    if (!Number.isFinite(cur) || !Number.isFinite(dur) || dur <= 0) return null

    const loopStart = start !== null && start !== undefined && Number.isFinite(Number(start)) ? Math.max(0, Math.min(dur, Number(start))) : 0
    const loopEnd = end !== null && end !== undefined && Number.isFinite(Number(end)) ? Math.max(0, Math.min(dur, Number(end))) : dur
    if (loopEnd <= loopStart) return null

    const lead = Number.isFinite(Number(leadSec)) && Number(leadSec) >= 0 ? Number(leadSec) : 0
    const threshold = Math.max(loopStart, loopEnd - lead)
    if (cur >= threshold || cur >= dur - 0.001) return loopStart
    return null
}
