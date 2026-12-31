import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { get, writable } from "svelte/store"
import { Main } from "../../types/IPC/Main"
import { SAVED_TEAM_KEY, type TeamApiRequest } from "../../types/SavedKeys"

const mockRequestMain = vi.fn()
const mockSendMain = vi.fn()

vi.mock("../IPC/main", () => ({
    requestMain: (...args: any[]) => mockRequestMain(...args),
    sendMain: (...args: any[]) => mockSendMain(...args)
}))

vi.mock("./request", () => ({
    send: vi.fn()
}))

vi.mock("../components/helpers/output", () => ({
    getFirstActiveOutput: () => null
}))

vi.mock("../components/helpers/shows", () => ({
    _show: () => ({ get: () => null, layouts: () => ({ ref: () => [[]] }) })
}))

vi.mock("../components/output/failSafe", () => ({
    blackoutActive: writable(false),
    failSafeActive: writable(false),
    logoActive: writable(false)
}))

vi.mock("../stores", () => ({
    activeProject: writable(null),
    activeShow: writable(null),
    connections: writable({}),
    outputs: writable({}),
    projects: writable({}),
    projectView: writable(false),
    shows: writable({}),
    showsCache: writable({}),
    special: writable({})
}))

import { chatMessages, stageChatMessages, stageMessage } from "../components/chat/chat"
import { special } from "../stores"
import { liveShareStatus, startLiveShare, stopLiveShare } from "./liveShareStore"
import { getSavedTeamApiKey, sharePortalLinkToTeamChat } from "./programmeStore"

describe("team key stays in main", () => {
    const origFetch = globalThis.fetch

    beforeEach(() => {
        mockRequestMain.mockReset()
        mockSendMain.mockReset()
        chatMessages.set([])
        stageChatMessages.set([])
        stageMessage.set(null)
        special.set({})
    })

    afterEach(async () => {
        await stopLiveShare()
        globalThis.fetch = origFetch
    })

    it("sends only the placeholder from the UI for Share to Musicians and Share Portal Link", async () => {
        const savedKey = SAVED_TEAM_KEY
        // main answers with a yes/no for the key, and sends the requests itself
        mockRequestMain.mockImplementation(async (channel: string, data: TeamApiRequest) => {
            if (channel === Main.TEAM_PROGRAMME_KEY_STATUS) return { hasKey: true, encryptionAvailable: true }
            if (channel === Main.TEAM_API_FETCH) {
                const res = await globalThis.fetch(data.url, { method: data.method, headers: data.headers, body: data.body })
                return { status: res.status, body: await res.text() }
            }
            return undefined
        })

        expect(await getSavedTeamApiKey()).toBe(savedKey)

        // 1. Share to musicians (startLiveShare) must send the string key in x-device-key
        const seenHeaders: Record<string, string>[] = []
        globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = String(input)
            const method = init?.method || "GET"
            const headers = (init?.headers || {}) as Record<string, string>
            if (method === "POST" && url.endsWith("/api/live")) {
                seenHeaders.push(headers)
                return new Response(
                    JSON.stringify({
                        code: "livecode1234567890ab",
                        writeToken: "wt_test_token_123456",
                        url: "https://myworship.jlycc.org/live#livecode1234567890ab",
                        expiresAt: "2026-12-28T22:00:00.000Z"
                    }),
                    { status: 201, headers: { "content-type": "application/json" } }
                )
            }
            return new Response(JSON.stringify({ ok: true }), { status: 200 })
        }) as typeof fetch

        const started = await (() => {
            special.set({ teamProgrammeBaseUrl: "https://myworship.test" })
            return startLiveShare()
        })()
        expect(started).toBe(true)
        expect(seenHeaders).toHaveLength(1)
        expect(seenHeaders[0]["x-device-key"]).toBe(savedKey)
        expect(get(liveShareStatus).active).toBe(true)
        expect(get(liveShareStatus).url).toBe("https://myworship.jlycc.org/live#livecode1234567890ab")

        // 2. Share portal link (sharePortalLinkToTeamChat) must send the string key in X-Team-Key
        //    and post to Team Chat only (never to stage screen)
        let seenInviteKey = ""
        const inviteFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = String(input)
            const headers = (init?.headers || {}) as Record<string, string>
            if (url === "https://myworship.test/api/team/v1/invite") {
                seenInviteKey = headers["X-Team-Key"] || ""
                return new Response(
                    JSON.stringify({
                        team: { id: "team-1", name: "Grace Fellowship" },
                        inviteUrl: "https://myworship.jlycc.org/team?invite=inv_tok_xyz"
                    }),
                    { status: 200, headers: { "content-type": "application/json" } }
                )
            }
            return new Response(JSON.stringify({ error: "Not found" }), { status: 404 })
        }) as typeof fetch

        const res = await sharePortalLinkToTeamChat({ fetchFn: inviteFetch })
        expect(res).toEqual({ ok: true, inviteUrl: "https://myworship.jlycc.org/team?invite=inv_tok_xyz" })
        expect(seenInviteKey).toBe(savedKey)

        const msgs = get(chatMessages)
        expect(msgs).toHaveLength(1)
        expect(msgs[0].text).toBe("Grace Fellowship Team Portal: https://myworship.jlycc.org/team?invite=inv_tok_xyz")
        expect(get(stageChatMessages)).toHaveLength(0)
        expect(get(stageMessage)).toBeNull()
    })
})
