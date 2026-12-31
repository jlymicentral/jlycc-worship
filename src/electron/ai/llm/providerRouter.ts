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
 * Routes completions to OpenRouter free models (default) with automatic fallback to Google AI Studio
 * on quota/error, then switches back once the cooldown expires.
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

    function buildChain(requested?: string, paid?: boolean, noFallback?: boolean): AIProviderId[] {
        const norm = normalizeProviderId(requested)
        if (noFallback) {
            return norm !== "auto" && runner.hasKey(norm) ? [norm] : []
        }
        if (paid) {
            return (["anthropic", "openai"] as AIProviderId[]).filter((id) => runner.hasKey(id))
        }
        // H1: "auto" ONLY uses free providers (openrouter -> google); paid providers require explicit selection or paid=true
        const base: AIProviderId[] = norm === "auto" ? ["openrouter", "google"] : [norm, ...(["openrouter", "google"] as AIProviderId[]).filter((p) => p !== norm)]
        const available = base.filter((id) => runner.hasKey(id))
        if (available.length <= 1) return available

        const ready = available.filter((id) => !isCooling(id))
        const cooling = available.filter((id) => isCooling(id))
        return [...ready, ...cooling]
    }

    async function complete(req: { providerId?: string; model?: string; paid?: boolean; noFallback?: boolean; options: LLMCompletionOptions }): Promise<LLMCompleteResponse> {
        const chain = buildChain(req.providerId, req.paid, req.noFallback)
        if (!chain.length) {
            return {
                text: "",
                error: req.paid ? "No paid AI key connected (Anthropic or OpenAI)." : req.noFallback ? "Requested AI provider is not connected." : "No free AI provider connected. Paste a Google AI Studio or OpenRouter API key in Connect AI."
            }
        }

        const primary = chain[0]
        let lastError = ""

        for (let i = 0; i < chain.length; i++) {
            const id = chain[i]
            const model = i === 0 && req.model && normalizeProviderId(req.providerId) === id ? req.model : defaultModelFor(id)
            try {
                const text = await runner.complete(id, model, req.options)
                if (!req.noFallback) delete coolUntil[id]
                return {
                    text,
                    providerUsed: id,
                    modelUsed: model,
                    ...(id !== primary ? { switchedFrom: primary } : {})
                }
            } catch (err: any) {
                lastError = err?.message || "AI request failed"
                // cancelled or out of time: no other provider, and no cooldown for this one
                if (req.options.signal?.aborted) return { text: "", error: "The AI request was cancelled or took longer than 30 seconds." }
                // M8: If Google default model is unavailable on a free key, try gemini-3.5-flash-lite before failing over
                if (id === "google" && model === GOOGLE_DEFAULT_MODEL && MODEL_NOT_FOUND_RE.test(lastError)) {
                    try {
                        const text = await runner.complete(id, GOOGLE_ALT_MODEL, req.options)
                        if (!req.noFallback) delete coolUntil[id]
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
                if (!req.noFallback) coolUntil[id] = now() + cooldownMs
            }
        }

        return { text: "", error: lastError || "All AI providers failed" }
    }

    function clearCooldown(id: AIProviderId) {
        delete coolUntil[id]
    }

    return { complete, isCooling, clearCooldown }
}
