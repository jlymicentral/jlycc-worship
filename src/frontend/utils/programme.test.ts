import http from "node:http"
import { afterEach, describe, expect, it } from "vitest"
import type { Show, TrimmedShows } from "../../types/Show"
import { createLiveShareClient, type LiveState } from "./liveShare"
import {
    fetchUpcomingProgrammes,
    matchProgrammeToLibrary,
    resolveProgrammeCurrentIndex,
    type LoadedProgramme,
    type RemoteProgramme
} from "./programme"
import { getTransposedShowPayload } from "./singerKey"

const SAMPLE_PROGRAMMES: RemoteProgramme[] = [
    {
        id: "prog-sunday-1",
        kind: "sunday",
        date: "2026-12-27",
        title: "Sunday Service - 10AM",
        items: [
            {
                time: "10:00",
                title: "Call to Worship",
                type: "other",
                leader: "Pastor Juan",
                noteLights: "Warm amber wash",
                noteSound: "Wireless mic 1"
            },
            {
                time: "10:05",
                title: "Opening Song",
                type: "song",
                leader: "Ana",
                songTitle: "Amazing Grace!",
                key: "G",
                noteLights: "Soft blue"
            },
            {
                time: "10:12",
                title: "Response Song",
                type: "song",
                leader: "Mark",
                songTitle: "Unwritten Song Not In Library",
                key: "D"
            },
            {
                time: "10:20",
                title: "Closing Prayer",
                type: "other",
                leader: "Elder Maria",
                note: "House lights up"
            }
        ]
    }
]

function startMockLiveAndProgrammeServer(validDeviceKey: string) {
    const sessions = new Map<string, { writeToken: string; state: LiveState | null; ended: boolean }>()
    const puts: LiveState[] = []
    let lastProgrammesDeviceKey: string | undefined

    const server = http.createServer((req, res) => {
        const url = new URL(req.url || "/", "http://127.0.0.1")
        const send = (status: number, body: unknown) => {
            res.writeHead(status, { "content-type": "application/json" })
            res.end(JSON.stringify(body))
        }

        if (req.method === "GET" && url.pathname === "/api/programmes") {
            lastProgrammesDeviceKey = typeof req.headers["x-device-key"] === "string" ? req.headers["x-device-key"] : undefined
            if (lastProgrammesDeviceKey !== validDeviceKey) {
                return send(401, { error: "Invalid device key" })
            }
            return send(200, { programmes: SAMPLE_PROGRAMMES })
        }

        if (req.method === "POST" && url.pathname === "/api/live") {
            if (req.headers["x-device-key"] !== validDeviceKey) {
                return send(401, { error: "Invalid device key" })
            }
            const code = "progtestcode12345678"
            const writeToken = "wt_prog_secret_0123456789"
            sessions.set(code, { writeToken, state: null, ended: false })
            return send(201, {
                code,
                writeToken,
                url: `https://app.jlycc.org/live/${code}`,
                expiresAt: new Date(Date.now() + 3600 * 1000).toISOString()
            })
        }

        const match = url.pathname.match(/^\/api\/live\/([^/]+)$/)
        if (!match) return send(404, { error: "Not found" })
        const session = sessions.get(match[1])
        if (!session) return send(404, { error: "Unknown session" })
        if (session.ended) return send(410, { error: "Session ended" })

        if (req.method === "GET") {
            return send(200, session.state || { seq: 0, title: "", slides: [], index: 0, blank: true })
        }
        if (req.headers["x-write-token"] !== session.writeToken) {
            return send(403, { error: "Invalid write token" })
        }
        if (req.method === "DELETE") {
            session.ended = true
            return send(200, { ok: true })
        }
        if (req.method === "PUT") {
            const chunks: Buffer[] = []
            req.on("data", (c: Buffer) => chunks.push(c))
            req.on("end", () => {
                const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as LiveState
                session.state = parsed
                puts.push(parsed)
                return send(200, { ok: true })
            })
            return
        }

        return send(405, { error: "Method not allowed" })
    })

    return new Promise<{
        url: string
        puts: LiveState[]
        getLastProgrammesDeviceKey: () => string | undefined
        close: () => Promise<void>
    }>((resolve) => {
        server.listen(0, "127.0.0.1", () => {
            const addr = server.address() as { port: number }
            resolve({
                url: `http://127.0.0.1:${addr.port}`,
                puts,
                getLastProgrammesDeviceKey: () => lastProgrammesDeviceKey,
                close: () => new Promise<void>((res) => server.close(() => res()))
            })
        })
    })
}

function makeAmazingGraceShow(): Show {
    return {
        name: "Amazing Grace",
        category: "song",
        timestamps: { created: 0, modified: null, used: null },
        meta: { key: "E" },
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
                                    { id: "c1", pos: 0, key: "E" },
                                    { id: "c2", pos: 14, key: "A" }
                                ]
                            }
                        ]
                    }
                ]
            }
        },
        layouts: {
            l1: { name: "Default", notes: "", slides: [{ id: "s1" }] }
        },
        media: {}
    } as unknown as Show
}

describe("programme & singer-key live integration", () => {
    let closeServer: (() => Promise<void>) | null = null

    afterEach(async () => {
        if (closeServer) {
            await closeServer()
            closeServer = null
        }
    })

    it("fetches upcoming programmes with x-device-key and handles auth failures", async () => {
        const mock = await startMockLiveAndProgrammeServer("dk_prog_123")
        closeServer = mock.close

        const empty = await fetchUpcomingProgrammes("", { baseUrl: mock.url })
        expect(empty.ok).toBe(false)

        const bad = await fetchUpcomingProgrammes("dk_wrong", { baseUrl: mock.url })
        expect(bad.ok).toBe(false)

        const good = await fetchUpcomingProgrammes("dk_prog_123", { baseUrl: mock.url })
        expect(good.ok).toBe(true)
        if (good.ok) {
            expect(good.programmes).toHaveLength(1)
            expect(good.programmes[0].title).toBe("Sunday Service - 10AM")
        }
        expect(mock.getLastProgrammesDeviceKey()).toBe("dk_prog_123")
    })

    it("matches library songs by title, lists missing songs, and never invents fake shows", () => {
        const library: TrimmedShows = {
            "show-amazing-grace": {
                name: "Amazing Grace",
                category: "song",
                timestamps: { created: 0, modified: null, used: null }
            }
        }
        let seq = 0
        const res = matchProgrammeToLibrary(SAMPLE_PROGRAMMES[0], library, () => `sec-${++seq}`)

        // 2 "other" sections + 1 matched song = 3 project entries; missing song is NOT invented
        expect(res.projectShows).toHaveLength(3)
        expect(res.projectShows[0]).toMatchObject({ type: "section", name: "10:00 · Call to Worship" })
        expect(res.projectShows[1]).toMatchObject({
            id: "show-amazing-grace",
            type: "show",
            singer: "Ana",
            key: "G"
        })
        expect(res.projectShows[2]).toMatchObject({ type: "section", name: "10:20 · Closing Prayer" })

        expect(res.missingSongs).toEqual([
            {
                title: "Unwritten Song Not In Library",
                key: "D",
                leader: "Mark",
                time: "10:12"
            }
        ])
        expect(res.projectToProgrammeIndex).toEqual([0, 1, 3])
        expect(res.showIdToProgrammeIndices["show-amazing-grace"]).toEqual([1])
    })

    it("pushes singer-key transposed slides, sounding key, and programme+current to PUT /api/live/CODE", async () => {
        const mock = await startMockLiveAndProgrammeServer("dk_prog_123")
        closeServer = mock.close

        const fetched = await fetchUpcomingProgrammes("dk_prog_123", { baseUrl: mock.url })
        expect(fetched.ok).toBe(true)
        if (!fetched.ok) return
        const prog = fetched.programmes[0]

        const library: TrimmedShows = {
            "show-amazing-grace": {
                name: "Amazing Grace",
                category: "song",
                timestamps: { created: 0, modified: null, used: null }
            }
        }
        const matched = matchProgrammeToLibrary(prog, library, () => "sec-id")
        const loaded: LoadedProgramme = {
            projectId: "proj-1",
            programmeId: prog.id,
            title: prog.title,
            date: prog.date,
            items: prog.items,
            projectToProgrammeIndex: matched.projectToProgrammeIndex,
            showIdToProgrammeIndices: matched.showIdToProgrammeIndices
        }

        const originalShow = makeAmazingGraceShow()
        const lineupRef = matched.projectShows[1] // Amazing Grace in G (from E, +3 semitones)
        const transposed = getTransposedShowPayload(originalShow, {
            showId: lineupRef.id,
            singer: lineupRef.singer,
            targetKey: lineupRef.key,
            singerKeyMap: {}
        })

        // Original stored show must remain untouched in E
        expect(originalShow.slides.s1.items[0].lines?.[0].chords?.[0].key).toBe("E")
        expect(transposed.key).toBe("G")

        const current = resolveProgrammeCurrentIndex(loaded, "show-amazing-grace", 1)
        expect(current).toBe(1)

        const client = createLiveShareClient({ baseUrl: mock.url })
        await client.start("dk_prog_123")

        await client.push({
            show: { ...originalShow, slides: transposed.slides },
            key: transposed.key,
            layoutRef: [{ id: "s1" }],
            index: 0,
            blank: false,
            programme: { items: loaded.items, current }
        })

        expect(mock.puts).toHaveLength(1)
        expect(mock.puts[0].key).toBe("G")
        expect(mock.puts[0].slides[0].lines[0].chords).toEqual([
            { pos: 0, key: "G" },
            { pos: 14, key: "C" }
        ])
        expect(mock.puts[0].programme).toEqual({
            items: prog.items,
            current: 1
        })

        // Blank slide keeps index >= 0 and retains programme for Lights/Sound crew views
        await client.push({
            show: { ...originalShow, slides: transposed.slides },
            key: transposed.key,
            layoutRef: [{ id: "s1" }],
            index: 0,
            blank: true,
            programme: { items: loaded.items, current: 3 }
        })
        expect(mock.puts[1].blank).toBe(true)
        expect(mock.puts[1].index).toBe(0)
        expect(mock.puts[1].programme).toEqual({
            items: prog.items,
            current: 3
        })

        await client.stop()
    })
})
