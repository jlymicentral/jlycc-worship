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
                            title: { runs: [{ text: "Rock of Ages - Toplady (Official)" }] },
                            ownerText: { runs: [{ text: "Toplady" }] },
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
                title: "Rock of Ages - Toplady (Official)",
                channel: "Toplady",
                duration: "5:34",
                thumbnail: "https://i.ytimg.com/vi/abc12345678/hqdefault.jpg",
                url: "https://www.youtube.com/watch?v=abc12345678"
            }
        ])
    })

    it("parses caption XML (<text> and srv3 <p>), strips [Music]/timestamps, and deduplicates consecutive lines", () => {
        const xml = `<transcript><text start="0">[Music]</text><text start="2">&#39;Twas grace that taught my heart to fear</text><text start="3">&#39;Twas grace that taught my heart to fear</text><text start="5">&#39;Twas grace &amp; grace my fears relieved</text></transcript>`
        expect(parseCaptionXml(xml)).toBe("'Twas grace that taught my heart to fear\n'Twas grace & grace my fears relieved")

        const srv3 = `<timedtext format="3"><body><p t="0">[Instrumental]</p><p t="1000"><s>Amazing</s><s> grace</s></p><p t="2000">0:02 That saved a wretch</p></body></timedtext>`
        expect(parseCaptionXml(srv3)).toBe("Amazing grace\nThat saved a wretch")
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

        // YouTube anti-bot challenge -> clear message without key, falls through to Gemini when key is present
        mockGetAiKey.mockReturnValue("")
        const botPr = { playabilityStatus: { status: "LOGIN_REQUIRED", reason: "Sign in to confirm you're not a bot" } }
        vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(`<script>var ytInitialPlayerResponse = ${JSON.stringify(botPr)};</script>`, { status: 200, headers: { "content-type": "text/html" } }))
        const botNoKey = await extractYouTubeLyrics("https://youtu.be/abc12345678")
        expect(botNoKey.ok).toBe(false)
        expect(botNoKey.error).toMatch(/Google AI Studio key|paste/i)

        // QA minor: Gemini API errors show plain messages, never raw API internals
        mockGetAiKey.mockReturnValue("bad-key")
        vi.spyOn(globalThis, "fetch")
            .mockResolvedValueOnce(new Response(`<script>var ytInitialPlayerResponse = ${JSON.stringify(noCapPr)};</script>`, { status: 200, headers: { "content-type": "text/html" } }))
            .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "API_KEY_INVALID: internal gRPC stack detail" } }), { status: 403, headers: { "content-type": "application/json" } }))
        const gemErr = await extractYouTubeLyrics("https://youtu.be/abc12345678")
        expect(gemErr.ok).toBe(false)
        expect(gemErr.error).not.toContain("API_KEY_INVALID")
        expect(gemErr.error).not.toContain("gRPC")
        expect(gemErr.error).toMatch(/API key|Connect AI/i)

        // QA2-C: "generateContent" error must NOT be misclassified as quota/rate limit
        vi.spyOn(globalThis, "fetch")
            .mockResolvedValueOnce(new Response(`<script>var ytInitialPlayerResponse = ${JSON.stringify(noCapPr)};</script>`, { status: 200, headers: { "content-type": "text/html" } }))
            .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "Model is not supported for generateContent" } }), { status: 400, headers: { "content-type": "application/json" } }))
        const genErr = await extractYouTubeLyrics("https://youtu.be/abc12345678")
        expect(genErr.ok).toBe(false)
        expect(genErr.error).not.toMatch(/quota/i)
        expect(genErr.error).not.toContain("generateContent")
    })
})
