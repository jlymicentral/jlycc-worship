import http from "node:http"
import { afterEach, describe, expect, it } from "vitest"
import type { Show } from "../../types/Show"
import { MAX_LIVE_PAYLOAD_BYTES, buildLiveState, createLiveShareClient, type LiveState } from "./liveShare"

interface MockSession {
    code: string
    writeToken: string
    expiresAt: string
    ended: boolean
    state: LiveState | null
}

function startMockServer(validDeviceKey: string) {
    const sessions = new Map<string, MockSession>()
    const puts: { code: string; state: LiveState }[] = []

    const server = http.createServer((req, res) => {
        const url = new URL(req.url || "/", "http://127.0.0.1")
        const send = (status: number, body: unknown) => {
            res.writeHead(status, { "content-type": "application/json" })
            res.end(JSON.stringify(body))
        }

        if (req.method === "POST" && url.pathname === "/api/live") {
            if (req.headers["x-device-key"] !== validDeviceKey) {
                return send(401, { error: "Invalid device key" })
            }
            const code = "abcdefghijklmnop1234"
            const writeToken = "wt_secret_token_0123456789"
            const expiresAt = new Date(Date.now() + 6 * 3600 * 1000).toISOString()
            sessions.set(code, { code, writeToken, expiresAt, ended: false, state: null })
            return send(201, { code, writeToken, url: `https://myworship.jlycc.org/live/${code}`, expiresAt })
        }

        const match = url.pathname.match(/^\/api\/live\/([^/]+)$/)
        if (!match) return send(404, { error: "Not found" })
        const code = match[1]
        const session = sessions.get(code)

        if (req.method === "GET") {
            if (!session) return send(404, { error: "Unknown session" })
            if (session.ended) return send(410, { error: "Session ended" })
            return send(200, session.state || { seq: 0, title: "", slides: [], index: 0, blank: true })
        }

        if (!session) return send(404, { error: "Unknown session" })
        if (session.ended) return send(410, { error: "Session ended" })
        if (req.headers["x-write-token"] !== session.writeToken) {
            return send(403, { error: "Invalid write token" })
        }

        if (req.method === "DELETE") {
            session.ended = true
            return send(200, { ok: true })
        }

        if (req.method === "PUT") {
            const chunks: Buffer[] = []
            let total = 0
            req.on("data", (chunk: Buffer) => {
                total += chunk.length
                chunks.push(chunk)
            })
            req.on("end", () => {
                if (total > MAX_LIVE_PAYLOAD_BYTES) {
                    return send(413, { error: "Payload too large" })
                }
                const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as LiveState
                session.state = parsed
                puts.push({ code, state: parsed })
                return send(200, { ok: true })
            })
            return
        }

        return send(405, { error: "Method not allowed" })
    })

    return new Promise<{ url: string; sessions: Map<string, MockSession>; puts: typeof puts; close: () => Promise<void> }>((resolve) => {
        server.listen(0, "127.0.0.1", () => {
            const addr = server.address() as { port: number }
            resolve({
                url: `http://127.0.0.1:${addr.port}`,
                sessions,
                puts,
                close: () => new Promise<void>((res) => server.close(() => res()))
            })
        })
    })
}

function makeSampleShow(key = "E"): Show {
    return {
        name: "Amazing Grace",
        category: null,
        timestamps: { created: 0, modified: null, used: null },
        meta: key ? { key } : {},
        settings: { activeLayout: "l1", template: null },
        slides: {
            s1: {
                group: "Verse 1",
                color: null,
                settings: {},
                notes: "",
                items: [
                    {
                        lines: [
                            {
                                align: "",
                                text: [{ value: "Amazing grace how sweet the sound", style: "" }],
                                chords: [
                                    { id: "c1", pos: 8, key: "A" },
                                    { id: "c2", pos: 0, key: "E" }
                                ]
                            }
                        ]
                    }
                ]
            },
            s2: {
                group: "Chorus",
                color: null,
                settings: {},
                notes: "",
                items: [
                    {
                        lines: [
                            {
                                align: "",
                                text: [{ value: "My chains are gone", style: "" }],
                                chords: [{ id: "c3", pos: 0, key: "B" }]
                            }
                        ]
                    }
                ]
            }
        },
        layouts: {
            l1: {
                name: "Default",
                notes: "",
                slides: [{ id: "s1" }, { id: "s2" }]
            }
        },
        media: {}
    } as unknown as Show
}

describe("liveShare contract client", () => {
    let closeServer: (() => Promise<void>) | null = null

    afterEach(async () => {
        if (closeServer) {
            await closeServer()
            closeServer = null
        }
    })

    it("builds slide state with sorted chords and optional key", () => {
        const show = makeSampleShow("E")
        const state = buildLiveState({ seq: 3, show, layoutRef: [{ id: "s1" }, { id: "s2" }], index: 0, blank: false })
        expect(state).toEqual({
            seq: 3,
            title: "Amazing Grace",
            key: "E",
            slides: [
                {
                    label: "Verse 1",
                    lines: [
                        {
                            text: "Amazing grace how sweet the sound",
                            chords: [
                                { pos: 0, key: "E" },
                                { pos: 8, key: "A" }
                            ]
                        }
                    ]
                },
                {
                    label: "Chorus",
                    lines: [
                        {
                            text: "My chains are gone",
                            chords: [{ pos: 0, key: "B" }]
                        }
                    ]
                }
            ],
            index: 0,
            blank: false
        })
    })

    it("omits lyrics and key when blank is true", () => {
        const state = buildLiveState({ seq: 4, show: makeSampleShow("E"), layoutRef: [{ id: "s1" }], index: 0, blank: true })
        expect(state).toEqual({
            seq: 4,
            title: "",
            slides: [],
            index: 0,
            blank: true
        })
    })

    it("keeps payload under 64KB while preserving current and next slide", () => {
        const hugeSlides: Record<string, any> = {}
        const layoutRef: { id: string }[] = []
        for (let i = 0; i < 40; i++) {
            const id = `s${i}`
            layoutRef.push({ id })
            hugeSlides[id] = {
                group: `Verse ${i + 1}`,
                color: null,
                settings: {},
                notes: "",
                items: [{ lines: [{ align: "", text: [{ value: "X".repeat(2500), style: "" }] }] }]
            }
        }
        const show = { ...makeSampleShow(""), slides: hugeSlides } as unknown as Show
        const state = buildLiveState({ seq: 1, show, layoutRef, index: 10, blank: false })
        const bytes = new TextEncoder().encode(JSON.stringify(state)).length
        expect(bytes).toBeLessThanOrEqual(MAX_LIVE_PAYLOAD_BYTES)
        expect(state.index).toBeGreaterThanOrEqual(0)
        expect(state.slides[state.index]?.label).toBe("Verse 11")
    })

    it("keeps a valid index even when a blank state is too large to send whole", () => {
        const programme = { items: [{ title: "X".repeat(MAX_LIVE_PAYLOAD_BYTES) }], current: 0 } as any
        const state = buildLiveState({ seq: 9, show: null, layoutRef: [], index: 0, blank: true, programme })
        expect(state).toEqual({ seq: 9, title: "", slides: [], index: 0, blank: true })
    })

    it("starts, pushes state, handles blank, and stops against mock server", async () => {
        const mock = await startMockServer("dk_valid_123")
        closeServer = mock.close

        const client = createLiveShareClient({ baseUrl: mock.url })
        expect(await client.start("")).toBeNull()
        expect(client.getLastError()).toMatch(/device key/i)

        const badSession = await client.start("dk_wrong")
        expect(badSession).toBeNull()
        expect(client.isActive()).toBe(false)

        const session = await client.start("dk_valid_123")
        expect(session).not.toBeNull()
        expect(session!.code.length).toBeGreaterThanOrEqual(16)
        expect(client.isActive()).toBe(true)

        const show = makeSampleShow("F")
        await client.push({ show, layoutRef: [{ id: "s1" }, { id: "s2" }], index: 0, blank: false })
        let getRes = await fetch(`${mock.url}/api/live/${session!.code}`)
        expect(getRes.status).toBe(200)
        let body = (await getRes.json()) as LiveState
        expect(body.seq).toBe(1)
        expect(body.title).toBe("Amazing Grace")
        expect(body.key).toBe("F")
        expect(body.index).toBe(0)
        expect(body.blank).toBe(false)

        await client.push({ show, layoutRef: [{ id: "s1" }, { id: "s2" }], index: 0, blank: true })
        getRes = await fetch(`${mock.url}/api/live/${session!.code}`)
        body = (await getRes.json()) as LiveState
        expect(body.seq).toBe(2)
        expect(body.blank).toBe(true)
        expect(body.slides).toEqual([])

        await client.stop()
        expect(client.isActive()).toBe(false)
        getRes = await fetch(`${mock.url}/api/live/${session!.code}`)
        expect(getRes.status).toBe(410)
    })

    it("never throws when the server is unreachable", async () => {
        const client = createLiveShareClient({ baseUrl: "http://127.0.0.1:1", timeoutMs: 250 })
        await expect(client.start("dk_valid_123")).resolves.toBeNull()
        await expect(client.push({ show: null, layoutRef: [], index: -1, blank: true })).resolves.toBeUndefined()
        await expect(client.stop()).resolves.toBeUndefined()
    })

    it("coalesces rapid pushes so the latest slide always wins", async () => {
        const seen: LiveState[] = []
        let releaseFirst!: () => void
        const firstGate = new Promise<void>((r) => (releaseFirst = r))
        let putCount = 0

        const fakeFetch: typeof fetch = async (input, init) => {
            const method = init?.method || "GET"
            if (method === "POST") {
                return new Response(JSON.stringify({ code: "code1234567890abcd", writeToken: "wt", url: "https://myworship.jlycc.org/live/code1234567890abcd", expiresAt: "2026-12-26T00:00:00.000Z" }), { status: 201 })
            }
            if (method === "PUT") {
                putCount++
                const body = JSON.parse(String(init?.body || "{}")) as LiveState
                seen.push(body)
                if (putCount === 1) await firstGate
                return new Response(JSON.stringify({ ok: true }), { status: 200 })
            }
            return new Response(JSON.stringify({ ok: true }), { status: 200 })
        }

        const client = createLiveShareClient({ baseUrl: "https://myworship.jlycc.org", fetchFn: fakeFetch })
        await client.start("dk")

        const show = makeSampleShow("E")
        const layoutRef = [{ id: "s1" }, { id: "s2" }]
        const p1 = client.push({ show, layoutRef, index: 0, blank: false })
        const p2 = client.push({ show, layoutRef, index: 1, blank: false })
        const p3 = client.push({ show, layoutRef, index: 0, blank: true })
        releaseFirst()
        await Promise.all([p1, p2, p3])

        expect(seen.length).toBe(2)
        expect(seen[0].index).toBe(0)
        expect(seen[0].blank).toBe(false)
        expect(seen[1].blank).toBe(true)
        expect(seen[1].seq).toBeGreaterThan(seen[0].seq)
    })
})
