import type { AIProviderId, LLMCompleteResponse, LLMCompletionOptions } from "../../../types/ai/Ai"

export const GOOGLE_DEFAULT_MODEL = "gemini-flash-latest"
export const GOOGLE_ALT_MODEL = "gemini-3.5-flash-lite"
export const OPENROUTER_DEFAULT_MODEL = "openrouter/free"

export interface ProviderRunner {
    hasKey: (id: AIProviderId) => boolean
    complete: (id: AIProviderId, model: string, options: LLMCompletionOptions) => Promise<string>
}

export interface RouterOptions {
    cooldownMs?: number
    now?: () => number
}

const DEFAULT_COOLDOWN_MS = 60_000
const MODEL_NOT_FOUND_RE = /model not found|not found|404|unsupported/i

function defaultModelFor(id: AIProviderId): string {
    if (id === "google") return GOOGLE_DEFAULT_MODEL
    if (id === "openrouter") return OPENROUTER_DEFAULT_MODEL
    if (id === "anthropic") return "claude-haiku-4-5"
    return "gpt-4o-mini"
}

export function normalizeProviderId(raw: string | undefined): AIProviderId | "auto" {
    if (!raw || raw === "none" || raw === "ollama" || raw === "auto") return "auto"
    if (raw === "google" || raw === "openrouter" || raw === "anthropic" || raw === "openai") return raw
    return "auto"
}

/**
 * Routes completions to Google AI Studio (main) with automatic fallback to OpenRouter
 * on quota/error, then switches back to Google once cooldown expires.
 * H1: Non-paid "auto" requests NEVER include paid providers (anthropic, openai).
 * M8: If gemini-flash-latest returns model-not-found, retries with gemini-3.5-flash-lite.
 */
export function createProviderRouter(runner: ProviderRunner, opts: RouterOptions = {}) {
    const cooldownMs = opts.cooldownMs ?? DEFAULT_COOLDOWN_MS
    const now = opts.now ?? Date.now
    const coolUntil: Partial<Record<AIProviderId, number>> = {}

    function isCooling(id: AIProviderId): boolean {
        const until = coolUntil[id] || 0
        if (until && now() >= until) {
            delete coolUntil[id]
            return false
        }
        return until > now()
    }

    function buildChain(requested?: string, paid?: boolean): AIProviderId[] {
        if (paid) {
            return (["anthropic", "openai"] as AIProviderId[]).filter((id) => runner.hasKey(id))
        }
        const norm = normalizeProviderId(requested)
        // H1: "auto" ONLY uses free providers (google -> openrouter); paid providers require explicit selection or paid=true
        const base: AIProviderId[] = norm === "auto" ? ["google", "openrouter"] : [norm, ...(["google", "openrouter"] as AIProviderId[]).filter((p) => p !== norm)]
        const available = base.filter((id) => runner.hasKey(id))
        if (available.length <= 1) return available

        const ready = available.filter((id) => !isCooling(id))
        const cooling = available.filter((id) => isCooling(id))
        return [...ready, ...cooling]
    }

    async function complete(req: { providerId?: string; model?: string; paid?: boolean; options: LLMCompletionOptions }): Promise<LLMCompleteResponse> {
        const chain = buildChain(req.providerId, req.paid)
        if (!chain.length) {
            return {
                text: "",
                error: req.paid
                    ? "No paid AI key connected (Anthropic or OpenAI)."
                    : "No free AI provider connected. Add a Google AI Studio or OpenRouter key in Connect AI."
            }
        }

        const primary = chain[0]
        let lastError = ""

        for (let i = 0; i < chain.length; i++) {
            const id = chain[i]
            const model = i === 0 && req.model && normalizeProviderId(req.providerId) === id ? req.model : defaultModelFor(id)
            try {
                const text = await runner.complete(id, model, req.options)
                delete coolUntil[id]
                return {
                    text,
                    providerUsed: id,
                    modelUsed: model,
                    ...(id !== primary ? { switchedFrom: primary } : {})
                }
            } catch (err: any) {
                lastError = err?.message || "AI request failed"
                // M8: If Google default model is unavailable on a free key, try gemini-3.5-flash-lite before failing over
                if (id === "google" && model === GOOGLE_DEFAULT_MODEL && MODEL_NOT_FOUND_RE.test(lastError)) {
                    try {
                        const text = await runner.complete(id, GOOGLE_ALT_MODEL, req.options)
                        delete coolUntil[id]
                        return {
                            text,
                            providerUsed: id,
                            modelUsed: GOOGLE_ALT_MODEL,
                            ...(id !== primary ? { switchedFrom: primary } : {})
                        }
                    } catch (altErr: any) {
                        lastError = altErr?.message || lastError
                    }
                }
                coolUntil[id] = now() + cooldownMs
            }
        }

        return { text: "", error: lastError || "All AI providers failed" }
    }

    function clearCooldown(id: AIProviderId) {
        delete coolUntil[id]
    }

    return { complete, isCooling, clearCooldown }
}
