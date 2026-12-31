import { beforeEach, describe, expect, it, vi } from "vitest"

const request = vi.hoisted(() => vi.fn())
vi.mock("./requests", () => ({ fetchRequest: request }))

import { cancelFindSong, findSong, parseSong } from "./aiSong"

const song = { title: "T", artist: "A", lyrics: "one\ntwo", source: "https://example.org/x" }
const reply = (stop_reason: string, ...texts: string[]) => ({ data: { stop_reason, content: texts.map((text) => ({ type: "text", text })) } })

beforeEach(() => request.mockReset())

describe("Claude song search", () => {
    it("asks nothing without a key", async () => {
        expect(await findSong("", "q")).toHaveProperty("error")
        expect(request).not.toHaveBeenCalled()
    })

    it("sends only web search, and continues a paused search", async () => {
        request.mockResolvedValueOnce(reply("pause_turn", "searching")).mockResolvedValueOnce(reply("end_turn", "```json\n", JSON.stringify(song), "\n```"))
        expect(await findSong("sk-test", "q")).toEqual(song)
        const [url, options] = request.mock.calls[1]
        expect(url).toBe("https://api.anthropic.com/v1/messages")
        expect(options.headers["x-api-key"]).toBe("sk-test")
        expect(options.body.tools.map((t: any) => t.name)).toEqual(["web_search"])
        expect(options.body.messages).toHaveLength(2)
    })

    it("reports a bad key and a cut answer", async () => {
        request.mockRejectedValueOnce(Object.assign(new Error("HTTP 401"), { response: { status: 401 } }))
        expect(await findSong("sk-bad", "q")).toMatchObject({ error: expect.stringContaining("API key") })
        request.mockResolvedValueOnce(reply("max_tokens", "{"))
        expect(await findSong("sk-test", "q")).toHaveProperty("error")
    })

    it("accepts a song only with lyrics and a web source", () => {
        const json = (change: object) => JSON.stringify({ ...song, ...change })
        expect(parseSong(json({}))).toEqual(song)
        for (const bad of [{ source: "file:///etc/passwd" }, { lyrics: "" }, { title: {} }, { title: "   " }, { lyrics: ["one"] }, { source: "https://example.org/" + "a".repeat(3000) }]) expect(parseSong(json(bad))).toHaveProperty("error")
        expect(parseSong(json({ artist: {} }))).toMatchObject({ artist: "" })
        // QA 0929 #8: never echo raw model "why" text verbatim to the chat
        expect(parseSong('{"error":"not found"}')).toEqual({ error: "Claude did not return a song. Try another title, or add the singer." })
        expect(parseSong('{"error":"Cannot reproduce copyrighted lyrics"}')).toEqual({ error: "Claude declined to return these lyrics. Try searching a song site or pasting the lyrics instead." })
        expect(parseSong("I cannot do that")).toHaveProperty("error")
    })

    it("aborts in-flight song search when cancelFindSong is called (QA 0929 #4)", async () => {
        request.mockImplementationOnce((_url: string, opts: any) => new Promise((_res, rej) => opts.signal.addEventListener("abort", () => rej(new Error("aborted")))))
        const pending = findSong("sk-test", "Rock of Ages", "req-1")
        cancelFindSong("req-1")
        expect(await pending).toEqual({ error: "Cancelled." })
    })
})
