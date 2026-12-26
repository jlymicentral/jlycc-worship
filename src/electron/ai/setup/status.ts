import type { AIProviderId, EngineStatus } from "../../../types/ai/Ai"
import { getLLMProvider } from "../llm/llmProviders"
import { getAiKey } from "./aiKeys"
import { LocalModelManager } from "./LocalModelManager"

async function checkConnectionStatus(providerId: AIProviderId, key: string, modelId: string): Promise<EngineStatus> {
    const provider = getLLMProvider(providerId)
    if (!provider) return { ready: false, error: "Unsupported provider" }
    const result = await provider.testConnection(key, modelId)
    return "error" in result ? { ready: false, error: result.error } : { ready: result.ok }
}

export async function aiGetModelStatus(data?: { engineId?: string; modelId?: string; customPath?: string }) {
    const status: Record<string, EngineStatus> = {}
    const { engineId: id, modelId = "", customPath } = data || {}

    if (!id || id === "nemotron") status.nemotron = await LocalModelManager.getStatus("nemotron", modelId, customPath)

    const remoteProviders: AIProviderId[] = ["google", "openrouter", "anthropic", "openai"]
    for (const providerId of remoteProviders) {
        if (!id || id === providerId) {
            const key = getAiKey(providerId)
            if (!key) {
                status[providerId] = { ready: false }
                continue
            }

            status[providerId] = await checkConnectionStatus(providerId, key, modelId)
        }
    }

    return status
}
