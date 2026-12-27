import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("../IPC/responsesMain", () => ({ createLog: vi.fn(), logError: vi.fn() }))
vi.mock("../utils/files", () => ({ createFolder: vi.fn() }))
const mockGetAiKey = vi.fn(() => "")
vi.mock("./setup/aiKeys", () => ({ getAiKey: (id: string) => mockGetAiKey(id) }))

import { buildGeminiYouTubeRequest, extractYouTubeLyrics, extractYouTubeVideoId, parseCaptionXml, parseWatchPagePlayerResponse, parseYouTubeSearchHtml } from "./youtubeSong"

describe("youtubeSong (search parser, captions-first, Gemini YouTube URL fallback)", () => {
    afterEach(() => {
        vi.restoreAllMocks()
        mockGetAiKey.mockReset()
        mockGetAiKey.mockReturnValue("")
    })

    it("extracts 11-char video IDs from watch, youtu.be, shorts, and live URLs", () => {
        expect(extractYouTubeVideoId("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10")).toBe("dQw4w9WgXcQ")
        expect(extractYouTubeVideoId("https://youtu.be/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ")
        expect(extractYouTubeVideoId("https://www.youtube.com/live/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ")
        expect(extractYouTubeVideoId("not a link")).toBeNull()
    })

    it("parses YouTube public search HTML ytInitialData into results with channel & duration", () => {
        const fakeData = {
            contents: {
                section: [
                    {
                        videoRenderer: {
                            videoId: "abc12345678",
                            title: { runs: [{ text: "Way Maker - Sinach (Official)" }] },
                            ownerText: { runs: [{ text: "Sinach" }] },
                            lengthText: { simpleText: "5:34" },
                            thumbnail: { thumbnails: [{ url: "https://i.ytimg.com/vi/abc12345678/hqdefault.jpg" }] }
                        }
                    }
                ]
            }
        }
        const html = `<html><script>var ytInitialData = ${JSON.stringify(fakeData)};</script></html>`
        const results = parseYouTubeSearchHtml(html)
        expect(results).toEqual([
            {
                videoId: "abc12345678",
                title: "Way Maker - Sinach (Official)",
                channel: "Sinach",
                duration: "5:34",
                thumbnail: "https://i.ytimg.com/vi/abc12345678/hqdefault.jpg",
                url: "https://www.youtube.com/watch?v=abc12345678"
            }
        ])
    })

    it("parses caption XML and strips [Music] tags and decodes HTML entities", () => {
        const xml = `<transcript><text start="0">[Music]</text><text start="2">All my life You&#39;ve been faithful</text><text start="5">All my life You&#39;ve been so &amp; so good</text></transcript>`
        expect(parseCaptionXml(xml)).toBe("All my life You've been faithful\nAll my life You've been so & so good")
    })

    it("builds official Gemini generateContent payload with file_data.file_uri", () => {
        const req = buildGeminiYouTubeRequest("abc12345678", "gemini-flash-latest")
        expect(req.url).toContain("/models/gemini-flash-latest:generateContent")
        expect(req.body.contents[0].parts[1]).toEqual({
            file_data: { mime_type: "video/mp4", file_uri: "https://www.youtube.com/watch?v=abc12345678" }
        })
        expect(req.body.contents[0].parts[0].text).toMatch(/Never invent/i)
    })

    it("returns clear error for private video, uses captions first, and falls back to Gemini with saved key", async () => {
        const privPr = { playabilityStatus: { status: "LOGIN_REQUIRED", reason: "This video is private" }, videoDetails: { title: "Private Song" } }
        const privHtml = `<script>var ytInitialPlayerResponse = ${JSON.stringify(privPr)};</script>`
        expect(parseWatchPagePlayerResponse(privHtml)?.status).toBe("LOGIN_REQUIRED")
        vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(privHtml, { status: 200, headers: { "content-type": "text/html" } }))
        const privRes = await extractYouTubeLyrics("https://youtu.be/abc12345678")
        expect(privRes.ok).toBe(false)
        expect(privRes.error).toMatch(/private/i)

        // No captions + no Gemini key -> clear error
        const noCapPr = { playabilityStatus: { status: "OK" }, videoDetails: { title: "Song A", author: "Artist A" } }
        vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(`<script>var ytInitialPlayerResponse = ${JSON.stringify(noCapPr)};</script>`, { status: 200, headers: { "content-type": "text/html" } }))
        const noKeyRes = await extractYouTubeLyrics("https://youtu.be/abc12345678")
        expect(noKeyRes.ok).toBe(false)
        expect(noKeyRes.error).toMatch(/Google AI Studio key/i)

        // No captions + saved Gemini key -> sends YouTube URL to Gemini
        mockGetAiKey.mockReturnValue("fake-google-key")
        vi.spyOn(globalThis, "fetch")
            .mockResolvedValueOnce(new Response(`<script>var ytInitialPlayerResponse = ${JSON.stringify(noCapPr)};</script>`, { status: 200, headers: { "content-type": "text/html" } }))
            .mockResolvedValueOnce(
                new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "[Chorus]\nYou are good" }] } }] }), {
                    status: 200,
                    headers: { "content-type": "application/json" }
                })
            )
        const gemRes = await extractYouTubeLyrics("https://youtu.be/abc12345678")
        expect(gemRes).toMatchObject({ ok: true, source: "gemini", title: "Song A", channel: "Artist A", lyrics: "[Chorus]\nYou are good" })
    })
})
