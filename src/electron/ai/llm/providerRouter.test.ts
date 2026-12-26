import { describe, expect, it } from "vitest"
import { createProviderRouter, GOOGLE_ALT_MODEL, GOOGLE_DEFAULT_MODEL, normalizeProviderId, OPENROUTER_DEFAULT_MODEL } from "./providerRouter"

describe("providerRouter (Google main -> OpenRouter fallback -> switch back)", () => {
    it("normalizes legacy saved ollama settings safely without crashing", () => {
        expect(normalizeProviderId("ollama")).toBe("auto")
        expect(normalizeProviderId(undefined)).toBe("auto")
        expect(normalizeProviderId("google")).toBe("google")
        expect(normalizeProviderId("openrouter")).toBe("openrouter")
    })

    it("uses Google AI Studio first, switches to OpenRouter on quota error, then switches back after cooldown", async () => {
        let clock = 1000
        let googleFails = true
        const calls: string[] = []

        const router = createProviderRouter(
            {
                hasKey: (id) => id === "google" || id === "openrouter",
                complete: async (id, model) => {
                    calls.push(`${id}:${model}`)
                    if (id === "google" && googleFails) throw new Error("Rate limit exceeded")
                    return `answered-by-${id}`
                }
            },
            { cooldownMs: 60_000, now: () => clock }
        )

        // 1. Google fails -> automatically falls back to OpenRouter
        const r1 = await router.complete({ providerId: "ollama", options: { prompt: "hello" } })
        expect(r1.text).toBe("answered-by-openrouter")
        expect(r1.providerUsed).toBe("openrouter")
        expect(r1.modelUsed).toBe(OPENROUTER_DEFAULT_MODEL)
        expect(r1.switchedFrom).toBe("google")
        expect(calls).toEqual([`google:${GOOGLE_DEFAULT_MODEL}`, `openrouter:${OPENROUTER_DEFAULT_MODEL}`])

        // 2. During cooldown (30s later), goes straight to OpenRouter without wasting a Google call
        clock += 30_000
        googleFails = false
        const r2 = await router.complete({ providerId: "auto", options: { prompt: "second" } })
        expect(r2.providerUsed).toBe("openrouter")
        expect(calls).toHaveLength(3)

        // 3. After cooldown (61s total), switches back to Google AI Studio
        clock += 31_000
        const r3 = await router.complete({ providerId: "auto", options: { prompt: "third" } })
        expect(r3.providerUsed).toBe("google")
        expect(r3.modelUsed).toBe(GOOGLE_DEFAULT_MODEL)
        expect(r3.switchedFrom).toBeUndefined()
    })

    it("returns a clear error when no keys are connected", async () => {
        const router = createProviderRouter({
            hasKey: () => false,
            complete: async () => "never"
        })
        const res = await router.complete({ options: { prompt: "hi" } })
        expect(res.text).toBe("")
        expect(res.error).toMatch(/No free AI provider connected/i)
    })

    it("H1: auto NEVER uses paid providers (anthropic/openai) without paid=true", async () => {
        const called: string[] = []
        const router = createProviderRouter({
            hasKey: (id) => id === "anthropic" || id === "openai",
            complete: async (id) => {
                called.push(id)
                return "paid-answer"
            }
        })
        const freeAttempt = await router.complete({ providerId: "auto", options: { prompt: "hi" } })
        expect(freeAttempt.text).toBe("")
        expect(called).toEqual([])

        const paidAttempt = await router.complete({ paid: true, options: { prompt: "fix mic" } })
        expect(paidAttempt.providerUsed).toBe("anthropic")
        expect(called).toEqual(["anthropic"])
    })

    it("M8: retries gemini-3.5-flash-lite when gemini-flash-latest returns model not found", async () => {
        const tried: string[] = []
        const router = createProviderRouter({
            hasKey: (id) => id === "google" || id === "openrouter",
            complete: async (id, model) => {
                tried.push(`${id}:${model}`)
                if (model === GOOGLE_DEFAULT_MODEL) throw new Error("Model not found")
                return "ok-alt"
            }
        })
        const res = await router.complete({ providerId: "auto", options: { prompt: "hi" } })
        expect(res.text).toBe("ok-alt")
        expect(res.providerUsed).toBe("google")
        expect(res.modelUsed).toBe(GOOGLE_ALT_MODEL)
        expect(tried).toEqual([`google:${GOOGLE_DEFAULT_MODEL}`, `google:${GOOGLE_ALT_MODEL}`])
    })
})
