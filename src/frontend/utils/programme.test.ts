import fs from "node:fs"
import http from "node:http"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import type { Show, TrimmedShows } from "../../types/Show"
import { createLiveShareClient, type LiveState } from "./liveShare"
import {
    DEFAULT_TEAM_PROGRAMME_BASE_URL,
    fetchTeamInviteUrl,
    fetchUpcomingProgrammes,
    matchProgrammeToLibrary,
    resolveProgrammeCurrentIndex,
    type LoadedProgramme,
    type RemoteProgramme
} from "./programme"
import { getTransposedShowPayload } from "./singerKey"

const TEAM_PROGRAMME_SUMMARY = {
    team: { id: "team-1", name: "Grace Fellowship" },
    programmes: [
        {
            id: "prog-sunday-1",
            title: "Sunday Service - 10AM",
            date: "2026-12-27",
            notes: "Rehearsal 8:00 AM",
            itemCount: 4
        }
    ]
}

const TEAM_PROGRAMME_DETAIL = {
    team: { id: "team-1", name: "Grace Fellowship" },
    service: {
        id: "prog-sunday-1",
        title: "Sunday Service - 10AM",
        date: "2026-12-27",
        notes: "Rehearsal 8:00 AM"
    },
    items: [
        {
            id: "it-1",
            position: 1,
            songId: null,
            title: "Call to Worship",
            key: "",
            defaultKey: "",
            chordPro: "",
            lines: [],
            groupNotes: { multimedia: "Warm amber wash", sound: "Wireless mic 1" }
        },
        {
            id: "it-2",
            position: 2,
            songId: "team-song-1",
            title: "Amazing Grace!",
            key: "G",
            defaultKey: "E",
            chordPro: "[G]Amazing grace",
            lines: [],
            groupNotes: { multimedia: "Soft blue", musicians: "Soft keys pad" }
        },
        {
            id: "it-3",
            position: 3,
            songId: "team-song-missing",
            title: "Unwritten Song Not In Library",
            key: "D",
            defaultKey: "D",
            chordPro: "[D]Sample",
            lines: [],
            groupNotes: {}
        },
        {
            id: "it-4",
            position: 4,
            songId: null,
            title: "Closing Prayer",
            key: "",
            defaultKey: "",
            chordPro: "",
            lines: [],
            groupNotes: { general: "House lights up" }
        }
    ]
}

function startMockTeamAndLiveServer(validTeamKey: string, validLiveDeviceKey = "dk_live_123") {
    const sessions = new Map<string, { writeToken: string; state: LiveState | null; ended: boolean }>()
    const puts: LiveState[] = []
    let lastTeamKey: string | undefined

    const server = http.createServer((req, res) => {
        const url = new URL(req.url || "/", "http://127.0.0.1")
        const send = (status: number, body: unknown) => {
            res.writeHead(status, { "content-type": "application/json" })
            res.end(JSON.stringify(body))
        }

        if (req.method === "GET" && url.pathname === "/api/team/v1/programmes") {
            lastTeamKey = typeof req.headers["x-team-key"] === "string" ? req.headers["x-team-key"] : undefined
            if (lastTeamKey !== validTeamKey) {
                return send(401, { error: "Valid X-Team-Key or Bearer token required." })
            }
            return send(200, TEAM_PROGRAMME_SUMMARY)
        }

        const progDetailMatch = url.pathname.match(/^\/api\/team\/v1\/programmes\/([^/]+)$/)
        if (req.method === "GET" && progDetailMatch) {
            lastTeamKey = typeof req.headers["x-team-key"] === "string" ? req.headers["x-team-key"] : undefined
            if (lastTeamKey !== validTeamKey) {
                return send(401, { error: "Valid X-Team-Key or Bearer token required." })
            }
            if (progDetailMatch[1] !== "prog-sunday-1") return send(404, { error: "Service not found." })
            return send(200, TEAM_PROGRAMME_DETAIL)
        }

        if (req.method === "POST" && url.pathname === "/api/live") {
            if (req.headers["x-device-key"] !== validLiveDeviceKey) {
                return send(401, { error: "Invalid device key" })
            }
            const code = "progtestcode12345678"
            const writeToken = "wt_prog_secret_0123456789"
            sessions.set(code, { writeToken, state: null, ended: false })
            return send(201, {
                code,
                writeToken,
                url: `https://myworship.jlycc.org/live#${code}`,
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
        getLastTeamKey: () => string | undefined
        close: () => Promise<void>
    }>((resolve) => {
        server.listen(0, "127.0.0.1", () => {
            const addr = server.address() as { port: number }
            resolve({
                url: `http://127.0.0.1:${addr.port}`,
                puts,
                getLastTeamKey: () => lastTeamKey,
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

describe("Team Dashboard programme & singer-key live integration", () => {
    let closeServer: (() => Promise<void>) | null = null

    afterEach(async () => {
        if (closeServer) {
            await closeServer()
            closeServer = null
        }
    })

    it("defaults to myworship.jlycc.org and fetches Team Dashboard Read API v1 programmes with X-Team-Key", async () => {
        expect(DEFAULT_TEAM_PROGRAMME_BASE_URL).toBe("https://myworship.jlycc.org")

        const mock = await startMockTeamAndLiveServer("mwt_team_key_123456")
        closeServer = mock.close

        const empty = await fetchUpcomingProgrammes("", { baseUrl: mock.url })
        expect(empty.ok).toBe(false)
        if (!empty.ok) expect(empty.error).toMatch(/Read API key/i)

        const bad = await fetchUpcomingProgrammes("mwt_wrong_key_000000", { baseUrl: mock.url })
        expect(bad.ok).toBe(false)

        const good = await fetchUpcomingProgrammes("mwt_team_key_123456", { baseUrl: mock.url })
        expect(good.ok).toBe(true)
        if (good.ok) {
            expect(good.programmes).toHaveLength(1)
            const prog = good.programmes[0]
            expect(prog.title).toBe("Sunday Service - 10AM")
            expect(prog.churchId).toBe("team-1")
            expect(prog.items).toHaveLength(4)
            expect(prog.items[0]).toMatchObject({
                time: "1",
                title: "Call to Worship",
                type: "other",
                noteLights: "Warm amber wash",
                noteSound: "Wireless mic 1"
            })
            expect(prog.items[1]).toMatchObject({
                time: "2",
                title: "Amazing Grace!",
                type: "song",
                songTitle: "Amazing Grace!",
                songId: "team-song-1",
                key: "G",
                noteLights: "Soft blue",
                note: "Musicians: Soft keys pad"
            })
            expect(prog.items[3]).toMatchObject({
                time: "4",
                title: "Closing Prayer",
                type: "other",
                note: "House lights up"
            })
        }
        expect(mock.getLastTeamKey()).toBe("mwt_team_key_123456")
    })

    it("matches Team Dashboard library songs by title, lists missing songs, and never invents fake shows", async () => {
        const mock = await startMockTeamAndLiveServer("mwt_team_key_123456")
        closeServer = mock.close

        const fetched = await fetchUpcomingProgrammes("mwt_team_key_123456", { baseUrl: mock.url })
        expect(fetched.ok).toBe(true)
        if (!fetched.ok) return
        const prog: RemoteProgramme = fetched.programmes[0]

        const library: TrimmedShows = {
            "show-amazing-grace": {
                name: "Amazing Grace",
                category: "song",
                timestamps: { created: 0, modified: null, used: null }
            }
        }
        let seq = 0
        const res = matchProgrammeToLibrary(prog, library, () => `sec-${++seq}`)

        expect(res.projectShows).toHaveLength(3)
        expect(res.projectShows[0]).toMatchObject({ type: "section", name: "1 · Call to Worship" })
        expect(res.projectShows[1]).toMatchObject({
            id: "show-amazing-grace",
            type: "show",
            key: "G"
        })
        expect(res.projectShows[2]).toMatchObject({ type: "section", name: "4 · Closing Prayer" })

        expect(res.missingSongs).toEqual([
            {
                title: "Unwritten Song Not In Library",
                key: "D",
                leader: "",
                time: "3"
            }
        ])
        expect(res.projectToProgrammeIndex).toEqual([0, 1, 3])
        expect(res.showIdToProgrammeIndices["show-amazing-grace"]).toEqual([1])
    })

    it("pushes singer-key transposed slides, sounding key, and programme+current to PUT /api/live/CODE", async () => {
        const mock = await startMockTeamAndLiveServer("mwt_team_key_123456", "dk_live_123")
        closeServer = mock.close

        const fetched = await fetchUpcomingProgrammes("mwt_team_key_123456", { baseUrl: mock.url })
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

        expect(originalShow.slides.s1.items[0].lines?.[0].chords?.[0].key).toBe("E")
        expect(transposed.key).toBe("G")

        const current = resolveProgrammeCurrentIndex(loaded, "show-amazing-grace", 1)
        expect(current).toBe(1)

        const client = createLiveShareClient({ baseUrl: mock.url })
        await client.start("dk_live_123")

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

        await client.stop()
    })

    it("stores Team Dashboard Read API key via safeStorage and filters IPC channels in preload.ts", () => {
        const aiKeys = fs.readFileSync(path.join(__dirname, "../../electron/ai/setup/aiKeys.ts"), "utf8")
        const preload = fs.readFileSync(path.join(__dirname, "../../electron/preload.ts"), "utf8")
        expect(aiKeys).toContain("teamProgrammeKey")
        expect(aiKeys).toMatch(/setTeamProgrammeKey[\s\S]*encryptSecret/)
        expect(preload).toMatch(/filteredChannelsData[\s\S]*"TEAM_PROGRAMME_SET_KEY"/)
        expect(preload).toMatch(/filteredChannelsData[\s\S]*"TEAM_PROGRAMME_GET_KEY"/)
    })

    it("fetches revocable Team Portal invite link and posts it via existing Team Chat send path", async () => {
        const fakeFetch: typeof fetch = async (input, init) => {
            const url = String(input)
            const key = (init?.headers as Record<string, string>)?.["X-Team-Key"]
            if (url === "https://myworship.jlycc.org/api/team/v1/invite" && key === "mwt_valid_key_1234567890") {
                return new Response(
                    JSON.stringify({
                        team: { id: "team-1", name: "Grace Fellowship" },
                        inviteUrl: "https://myworship.jlycc.org/team?invite=inv_tok_abc123"
                    }),
                    { status: 200, headers: { "content-type": "application/json" } }
                )
            }
            return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 })
        }

        const missing = await fetchTeamInviteUrl("", { fetchFn: fakeFetch })
        expect(missing.ok).toBe(false)

        const bad = await fetchTeamInviteUrl("mwt_wrong", { fetchFn: fakeFetch })
        expect(bad.ok).toBe(false)

        const ok = await fetchTeamInviteUrl("mwt_valid_key_1234567890", { fetchFn: fakeFetch })
        expect(ok).toEqual({
            ok: true,
            teamName: "Grace Fellowship",
            inviteUrl: "https://myworship.jlycc.org/team?invite=inv_tok_abc123"
        })

        // Verify LiveChatDock reuses sendOutgoingChatMessage(..., false) and phone client renders tappable links safely
        const dock = fs.readFileSync(path.join(__dirname, "../components/chat/LiveChatDock.svelte"), "utf8")
        expect(dock).toContain('data-testid="share-portal-link-btn"')
        expect(dock).toContain("sendOutgoingChatMessage(`${res.teamName} Team Portal: ${res.inviteUrl}`, \"Operator\", undefined, false)")

        const phoneJs = fs.readFileSync(path.join(__dirname, "../../server/team/team.js"), "utf8")
        expect(phoneJs).toContain("appendMessageText")
        expect(phoneJs).toContain('rel = "noopener noreferrer"')
        expect(phoneJs).not.toContain("innerHTML")
    })
})
