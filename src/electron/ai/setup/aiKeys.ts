import { safeStorage } from "electron"
import type { AIProviderId, AiKeyStatus } from "../../../types/ai/Ai"
import { getStoreValue, setStoreValue } from "../../data/store"
import { getLLMProvider } from "../llm/llmProviders"

interface EncryptedSecret {
    enc: "safeStorage"
    v: string
}

function isEncrypted(val: unknown): val is EncryptedSecret {
    return !!val && typeof val === "object" && (val as any).enc === "safeStorage" && typeof (val as any).v === "string"
}

export function isEncryptionAvailable(): boolean {
    try {
        return typeof safeStorage?.isEncryptionAvailable === "function" && safeStorage.isEncryptionAvailable()
    } catch {
        return false
    }
}

function encryptSecret(plain: string): EncryptedSecret | null {
    if (!isEncryptionAvailable()) return null
    return { enc: "safeStorage", v: safeStorage.encryptString(plain).toString("base64") }
}

function decryptSecret(stored: unknown): string {
    if (!stored) return ""
    if (isEncrypted(stored)) {
        if (!isEncryptionAvailable()) return ""
        try {
            return safeStorage.decryptString(Buffer.from(stored.v, "base64"))
        } catch {
            return ""
        }
    }
    // Never leave legacy plaintext unreadable if an older profile had one; re-save encrypts it.
    return typeof stored === "string" ? stored : ""
}

export function getAiKey(providerId: AIProviderId): string {
    const secrets = getStoreValue({ file: "ACCESS", key: "secrets" }) || {}
    return decryptSecret(secrets.aiProviders?.[providerId])
}

export function getAiKeyStatus(): AiKeyStatus {
    const google = Boolean(getAiKey("google"))
    const openrouter = Boolean(getAiKey("openrouter"))
    const anthropic = Boolean(getAiKey("anthropic"))
    const openai = Boolean(getAiKey("openai"))
    return {
        google,
        openrouter,
        anthropic,
        openai,
        connected: google || openrouter || anthropic || openai,
        hasPaidKey: anthropic || openai,
        encryptionAvailable: isEncryptionAvailable()
    }
}

export async function setAiKey(data: { providerId: AIProviderId; key: string }): Promise<{ ok: boolean; error?: string }> {
    const trimmed = (data.key || "").trim()
    const secrets = getStoreValue({ file: "ACCESS", key: "secrets" }) || {}
    const aiProviders = { ...(secrets.aiProviders || {}) }

    if (!trimmed) {
        delete aiProviders[data.providerId]
        setStoreValue({ file: "ACCESS", key: "secrets", value: { ...secrets, aiProviders } })
        return { ok: true }
    }

    const provider = getLLMProvider(data.providerId)
    if (!provider) return { ok: false, error: "Unsupported AI provider" }

    // Test key before saving; never log the key
    const result = await provider.testConnection(trimmed, "")
    if (!result.ok) return { ok: false, error: result.error || "Invalid API key" }

    const encrypted = encryptSecret(trimmed)
    if (!encrypted) return { ok: false, error: "Secure OS keychain encryption is unavailable; key was not saved in plaintext." }

    aiProviders[data.providerId] = encrypted
    setStoreValue({ file: "ACCESS", key: "secrets", value: { ...secrets, aiProviders } })
    return { ok: true }
}
