import type { AIProviderId, LLMCompleteResponse, LLMCompletionOptions } from "../../../types/ai/Ai"
import { getAiKey } from "../setup/aiKeys"
import { getCliAccountsManager } from "./cliAccounts"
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

export async function completeLLM(data: { providerId?: AIProviderId | "auto" | string; model?: string; paid?: boolean; options: LLMCompletionOptions }): Promise<LLMCompleteResponse> {
    const normalized = normalizeProviderId(data.providerId)
    if (normalized === "auto") {
        const cliRes = await getCliAccountsManager().completeAuto(data.options)
        if (cliRes) return cliRes
    }
    return router.complete({
        providerId: normalized,
        model: data.model,
        paid: data.paid,
        options: data.options
    })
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
