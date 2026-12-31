import { afterEach, describe, expect, it, vi } from "vitest"
vi.mock("../../../IPC/responsesMain", () => ({ createLog: vi.fn(), logError: vi.fn() }))
vi.mock("../../../utils/files", () => ({ createFolder: vi.fn() }))
import { createProviderRouter, GOOGLE_ALT_MODEL, GOOGLE_DEFAULT_MODEL } from "../providerRouter"
import { googleProvider } from "./google"
import { openrouterProvider } from "./openrouter"

function jsonResponse(status: number, body: any): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" }
    })
}

describe("AI provider testConnection (real tiny generation, plain errors)", () => {
    afterEach(() => {
        vi.restoreAllMocks()
    })

    it("Google testConnection sends POST :generateContent (not metadata GET) and passes on valid generation", async () => {
        const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse(200, { candidates: [{ content: { parts: [{ text: "OK" }] }, finishReason: "STOP" }] }))

        const res = await googleProvider.testConnection("fake-gemini-key", "")
        expect(res).toEqual({ ok: true })
        expect(fetchMock).toHaveBeenCalledTimes(1)
        const [url, init] = fetchMock.mock.calls[0]
        expect(String(url)).toContain(`/models/${GOOGLE_DEFAULT_MODEL}:generateContent`)
        expect(init?.method).toBe("POST")
    })

    it("Google testConnection surfaces real provider error in plain words on 429 quota or 400 invalid key", async () => {
        vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse(429, { error: { message: "Quota exceeded for quota metric" } }))
        const quotaRes = await googleProvider.testConnection("fake-key", "")
        expect(quotaRes.ok).toBe(false)
        if (!quotaRes.ok) {
            expect(quotaRes.error).toMatch(/Quota or rate limit exceeded/i)
            expect(quotaRes.error).toContain("Quota exceeded for quota metric")
        }

        vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse(400, { error: { message: "API key not valid. Please pass a valid API key." } }))
        const badKeyRes = await googleProvider.testConnection("bad-key", "")
        expect(badKeyRes.ok).toBe(false)
        if (!badKeyRes.ok) {
            expect(badKeyRes.error).toContain("API key not valid")
        }
    })

    it("Google testConnection retries alt model when default model returns 404", async () => {
        const fetchMock = vi
            .spyOn(globalThis, "fetch")
            .mockResolvedValueOnce(jsonResponse(404, { error: { message: "models/gemini-flash-latest is not found" } }))
            .mockResolvedValueOnce(jsonResponse(200, { candidates: [{ content: { parts: [{ text: "OK" }] }, finishReason: "STOP" }] }))

        const res = await googleProvider.testConnection("fake-key", "")
        expect(res).toEqual({ ok: true })
        expect(fetchMock).toHaveBeenCalledTimes(2)
        expect(String(fetchMock.mock.calls[1][0])).toContain(`/models/${GOOGLE_ALT_MODEL}:generateContent`)
    })

    it("OpenRouter testConnection only asks about the key (no model run) and surfaces the real error", async () => {
        const fetchMock = vi
            .spyOn(globalThis, "fetch")
            .mockResolvedValueOnce(jsonResponse(200, { data: { label: "key" } }))
            .mockResolvedValueOnce(jsonResponse(401, { error: { message: "User not found." } }))

        const okRes = await openrouterProvider.testConnection("fake-or-key", "")
        expect(okRes).toEqual({ ok: true })
        expect(String(fetchMock.mock.calls[0][0])).toBe("https://openrouter.ai/api/v1/key")
        expect(fetchMock.mock.calls[0][1]?.method).toBe("GET")

        const failRes = await openrouterProvider.testConnection("bad-or-key", "")
        expect(failRes.ok).toBe(false)
        if (!failRes.ok) {
            expect(failRes.error).toMatch(/Invalid API key/i)
            expect(failRes.error).toContain("User not found.")
        }
    })

    it("OpenRouter's free default tries the next free model when one is busy", async () => {
        const list = { data: ["one:free", "two:free"].map((id, i) => ({ id, context_length: 10 - i, supported_parameters: ["response_format"] })) }
        const fetchMock = vi
            .spyOn(globalThis, "fetch")
            .mockResolvedValueOnce(jsonResponse(200, list))
            .mockResolvedValueOnce(jsonResponse(429, { error: { message: "busy" } }))
            .mockResolvedValueOnce(jsonResponse(200, { choices: [{ message: { content: "Hello" } }] }))

        expect(await openrouterProvider.complete("fake-or-key", "openrouter/free", { prompt: "hi" })).toBe("Hello")
        expect(fetchMock.mock.calls.slice(1).map((call) => JSON.parse(String(call[1]?.body)).model)).toEqual(["one:free", "two:free"])
    })

    it("clearCooldown lets a newly saved OpenRouter key work immediately on providerId='auto'", async () => {
        let clock = 1000
        let failMain = true
        const router = createProviderRouter(
            {
                hasKey: (id) => id === "google" || id === "openrouter",
                complete: async (id) => {
                    if (id === "openrouter" && failMain) throw new Error("API key not valid")
                    return `ok-${id}`
                }
            },
            { cooldownMs: 60_000, now: () => clock }
        )

        const r1 = await router.complete({ providerId: "auto", options: { prompt: "hi" } })
        expect(r1.providerUsed).toBe("google")
        expect(router.isCooling("openrouter")).toBe(true)

        // User pastes a valid OpenRouter key -> cooldown cleared immediately
        failMain = false
        router.clearCooldown("openrouter")
        expect(router.isCooling("openrouter")).toBe(false)

        const r2 = await router.complete({ providerId: "auto", options: { prompt: "hi" } })
        expect(r2.providerUsed).toBe("openrouter")
        expect(r2.switchedFrom).toBeUndefined()
    })
})
