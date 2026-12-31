import type { AIProviderId, LLMCompleteResponse, LLMCompletionOptions } from "../../../types/ai/Ai"
import { getAiKey } from "../setup/aiKeys"
import { createProviderRouter, normalizeProviderId } from "./providerRouter"
import { anthropicProvider } from "./providers/anthropic"
import { googleProvider } from "./providers/google"
import { openaiProvider } from "./providers/openai"
import { openrouterProvider } from "./providers/openrouter"

export const llmProviders: Record<AIProviderId, typeof googleProvider | typeof openrouterProvider | typeof anthropicProvider | typeof openaiProvider> = {
    google: googleProvider,
    openrouter: openrouterProvider,
    anthropic: anthropicProvider,
    openai: openaiProvider
}

export function getLLMProvider(id: string) {
    return (llmProviders as Record<string, any>)[id] || null
}

const router = createProviderRouter({
    hasKey: (id) => Boolean(getAiKey(id)),
    complete: (id, model, options) => llmProviders[id].complete(getAiKey(id), model, options)
})

export function clearProviderCooldown(id: AIProviderId) {
    router.clearCooldown(id)
}

// requests the operator can cancel, by id
const running = new Map<string, AbortController>()
const CANCELLABLE_DEADLINE_MS = 30_000

export function cancelLLM(cancelId: string) {
    running.get(cancelId)?.abort()
}

export async function completeLLM(data: { providerId?: AIProviderId | "auto" | string; model?: string; paid?: boolean; noFallback?: boolean; cancelId?: string; options: LLMCompletionOptions }): Promise<LLMCompleteResponse> {
    const normalized = normalizeProviderId(data.providerId)
    let options = data.options
    if (data.cancelId) {
        const controller = new AbortController()
        running.set(data.cancelId, controller)
        // one deadline for the whole request, provider fallbacks included
        options = { ...options, timeout: CANCELLABLE_DEADLINE_MS, signal: (AbortSignal as any).any([controller.signal, AbortSignal.timeout(CANCELLABLE_DEADLINE_MS)]) }
    }
    try {
        return await router.complete({ providerId: normalized, model: data.model, paid: data.paid, noFallback: data.noFallback, options })
    } finally {
        if (data.cancelId) running.delete(data.cancelId)
    }
}

export function fetchProviderModels(providerId: string) {
    const provider = getLLMProvider(providerId)
    if (!provider) return []
    try {
        const key = getAiKey(providerId as AIProviderId)
        if (!key) return []
        return provider.fetchModels(key)
    } catch {
        return []
    }
}
