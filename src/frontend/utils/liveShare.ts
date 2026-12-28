import type { Show } from "../../types/Show"
import type { LiveProgrammeState } from "./programme"

export const DEFAULT_LIVE_SHARE_BASE_URL = "https://myworship.jlycc.org"
export const MAX_LIVE_PAYLOAD_BYTES = 65536
const DEFAULT_TIMEOUT_MS = 5000

export interface LiveChord {
    pos: number
    key: string
}

export interface LiveLine {
    text: string
    chords: LiveChord[]
}

export interface LiveSlide {
    label: string
    lines: LiveLine[]
}

export interface LiveState {
    seq: number
    title: string
    key?: string
    slides: LiveSlide[]
    index: number
    blank: boolean
    programme?: LiveProgrammeState
}

export interface LiveSession {
    code: string
    writeToken: string
    url: string
    expiresAt: string
}

export interface LiveSlideInput {
    show: Show | null | undefined
    layoutRef: { id: string }[]
    index: number
    blank: boolean
    /** Optional singer-key override (takes precedence over show.meta.key). */
    key?: string
    /** Optional active service programme and current item index. */
    programme?: LiveProgrammeState
}

export interface LiveShareClientOptions {
    baseUrl?: string
    fetchFn?: typeof fetch
    timeoutMs?: number
}

const encoder = new TextEncoder()

function byteLength(text: string): number {
    return encoder.encode(text).length
}

function trimBaseUrl(url: string): string {
    return (url || DEFAULT_LIVE_SHARE_BASE_URL).replace(/\/+$/, "")
}

export function buildLiveState({ seq, show, layoutRef, index, blank, key: keyOverride, programme }: LiveSlideInput & { seq: number }): LiveState {
    if (blank || !show || !layoutRef.length || index < 0 || index >= layoutRef.length) {
        const blankState: LiveState = {
            seq,
            title: "",
            slides: [],
            index: 0,
            blank: true,
            ...(programme ? { programme } : {})
        }
        return fitPayload(blankState)
    }

    const rawSlides = show.slides || {}
    const slides: LiveSlide[] = layoutRef.map((ref) => {
        const slide = rawSlides[ref.id]
        const label = slide?.group || ""
        const lines: LiveLine[] = []
        ;(slide?.items || []).forEach((item) => {
            ;(item.lines || []).forEach((line) => {
                const text = (line.text || []).map((t) => t.value).join("")
                const chords: LiveChord[] = (line.chords || []).map((c) => ({ pos: c.pos, key: c.key })).sort((a, b) => a.pos - b.pos)
                lines.push({ text, chords })
            })
        })
        return { label, lines }
    })

    const key = (keyOverride ?? show.meta?.key ?? "").trim()
    const state: LiveState = {
        seq,
        title: show.name || "",
        ...(key ? { key } : {}),
        slides,
        index,
        blank: false,
        ...(programme ? { programme } : {})
    }

    return fitPayload(state)
}

// Trim slides farthest from the live index (keeping current + next slide) until under 64KB.
function fitPayload(state: LiveState): LiveState {
    if (byteLength(JSON.stringify(state)) <= MAX_LIVE_PAYLOAD_BYTES) return state

    let start = 0
    let end = state.slides.length
    let current = state.index

    while (end - start > 1 && byteLength(JSON.stringify({ ...state, slides: state.slides.slice(start, end), index: current - start })) > MAX_LIVE_PAYLOAD_BYTES) {
        const distStart = current - start
        const distEnd = end - 1 - (current + 1)
        if (distEnd >= distStart && end - 1 > current) {
            end--
        } else if (start < current) {
            start++
        } else if (end - 1 > current) {
            end--
        } else {
            break
        }
    }

    const fitted = {
        ...state,
        slides: state.slides.slice(start, end),
        index: current - start
    }

    if (byteLength(JSON.stringify(fitted)) <= MAX_LIVE_PAYLOAD_BYTES) return fitted

    // Last resort: drop chords/truncate lines on the single active slide if it alone exceeds 64KB.
    const active = fitted.slides[fitted.index]
    if (!active) return { seq: state.seq, title: "", slides: [], index: 0, blank: true }
    const noChords: LiveSlide = { label: active.label, lines: active.lines.map((l) => ({ text: l.text, chords: [] })) }
    return { ...fitted, slides: [noChords], index: 0 }
}

export function createLiveShareClient(options: LiveShareClientOptions = {}) {
    const baseUrl = trimBaseUrl(options.baseUrl || DEFAULT_LIVE_SHARE_BASE_URL)
    const fetchFn = options.fetchFn || globalThis.fetch
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS

    let session: LiveSession | null = null
    let seq = 0
    let lastError = ""
    let inFlight: Promise<void> | null = null
    let pending: LiveSlideInput | null = null

    async function fetchWithTimeout(url: string, init: RequestInit, useKeepalive = false): Promise<Response> {
        if (useKeepalive) {
            return fetchFn(url, { ...init, keepalive: true })
        }
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), timeoutMs)
        try {
            return await fetchFn(url, { ...init, signal: controller.signal })
        } finally {
            clearTimeout(timer)
        }
    }

    async function start(deviceKey: string): Promise<LiveSession | null> {
        const trimmedKey = deviceKey.trim()
        if (!trimmedKey) {
            lastError = "Add your device key in Settings → Share first."
            return null
        }
        lastError = ""
        try {
            const res = await fetchWithTimeout(`${baseUrl}/api/live`, {
                method: "POST",
                headers: { "x-device-key": trimmedKey }
            })
            if (!res.ok) {
                const body = await res.json().catch(() => ({}))
                lastError = (body as { error?: string })?.error || `Could not start live share (${res.status}).`
                return null
            }
            const data = (await res.json()) as Partial<LiveSession>
            if (!data.code || !data.writeToken || !data.url || !data.expiresAt) {
                lastError = "Server returned an incomplete live share session."
                return null
            }
            session = {
                code: data.code,
                writeToken: data.writeToken,
                url: data.url,
                expiresAt: data.expiresAt
            }
            seq = 0
            pending = null
            return session
        } catch (err: any) {
            lastError = err?.name === "AbortError" ? "Live share server timed out." : "Could not reach live share server."
            return null
        }
    }

    async function sendOne(activeSession: LiveSession, input: LiveSlideInput): Promise<void> {
        seq++
        const payload = buildLiveState({ seq, ...input })
        try {
            const res = await fetchWithTimeout(`${baseUrl}/api/live/${encodeURIComponent(activeSession.code)}`, {
                method: "PUT",
                headers: {
                    "content-type": "application/json",
                    "x-write-token": activeSession.writeToken
                },
                body: JSON.stringify(payload)
            })
            if (!res.ok) {
                lastError = `Failed to update musicians (${res.status}).`
                if (res.status === 404 || res.status === 410) {
                    session = null
                }
            } else {
                lastError = ""
            }
        } catch (err: any) {
            lastError = err?.name === "AbortError" ? "Live share update timed out." : "Could not reach live share server."
        }
    }

    function push(input: LiveSlideInput): Promise<void> {
        if (!session) return Promise.resolve()
        pending = input
        if (inFlight) return inFlight

        const drain = async () => {
            while (pending && session) {
                const next = pending
                pending = null
                await sendOne(session, next)
            }
        }

        inFlight = drain().finally(() => {
            inFlight = null
        })
        return inFlight
    }

    async function stop(opts: { keepalive?: boolean } = {}): Promise<void> {
        const activeSession = session
        session = null
        pending = null
        if (!activeSession) return
        try {
            await fetchWithTimeout(
                `${baseUrl}/api/live/${encodeURIComponent(activeSession.code)}`,
                {
                    method: "DELETE",
                    headers: { "x-write-token": activeSession.writeToken }
                },
                Boolean(opts.keepalive)
            )
        } catch {
            // Stop must never throw or block app close.
        }
    }

    return {
        start,
        push,
        stop,
        isActive: () => session !== null,
        getSession: () => session,
        getLastError: () => lastError
    }
}
