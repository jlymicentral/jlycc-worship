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

let cachedEncryptionAvailable: boolean | null = null

export function isEncryptionAvailable(): boolean {
    if (cachedEncryptionAvailable !== null) return cachedEncryptionAvailable
    try {
        // LOW: Avoid synchronous D-Bus keyring freeze in headless Linux sessions without a session bus
        if (process.platform === "linux" && !process.env.DBUS_SESSION_BUS_ADDRESS) {
            cachedEncryptionAvailable = false
            return false
        }
        if (typeof (safeStorage as any)?.getSelectedStorageBackend === "function" && (safeStorage as any).getSelectedStorageBackend() === "basic_text") {
            cachedEncryptionAvailable = false
            return false
        }
        cachedEncryptionAvailable = typeof safeStorage?.isEncryptionAvailable === "function" && safeStorage.isEncryptionAvailable()
        return cachedEncryptionAvailable
    } catch {
        cachedEncryptionAvailable = false
        return false
    }
}

function encryptSecret(plain: string): EncryptedSecret | null {
    if (!isEncryptionAvailable()) return null
    return { enc: "safeStorage", v: safeStorage.encryptString(plain).toString("base64") }
}

function decryptSecret(stored: unknown): { value: string; wasPlaintext: boolean } {
    if (!stored) return { value: "", wasPlaintext: false }
    if (isEncrypted(stored)) {
        if (!isEncryptionAvailable()) return { value: "", wasPlaintext: false }
        try {
            return { value: safeStorage.decryptString(Buffer.from(stored.v, "base64")), wasPlaintext: false }
        } catch {
            return { value: "", wasPlaintext: false }
        }
    }
    return { value: typeof stored === "string" ? stored : "", wasPlaintext: typeof stored === "string" && stored.length > 0 }
}

export function getAiKey(providerId: AIProviderId): string {
    const secrets = getStoreValue({ file: "ACCESS", key: "secrets" }) || {}
    const { value, wasPlaintext } = decryptSecret(secrets.aiProviders?.[providerId])
    // M1: Migrate legacy plaintext keys to safeStorage immediately on read when keychain is available
    if (wasPlaintext && value) {
        const encrypted = encryptSecret(value)
        if (encrypted) {
            const aiProviders = { ...(secrets.aiProviders || {}), [providerId]: encrypted }
            setStoreValue({ file: "ACCESS", key: "secrets", value: { ...secrets, aiProviders } })
        }
    }
    return value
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
