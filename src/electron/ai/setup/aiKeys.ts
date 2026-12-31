import { safeStorage } from "electron"
import type { AIProviderId, AiKeyStatus } from "../../../types/ai/Ai"
import { getStoreValue, setStoreValue } from "../../data/store"
import { clearProviderCooldown, getLLMProvider } from "../llm/llmProviders"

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
        // LOW: Avoid synchronous D-Bus keyring freeze ONLY in headless Linux without a session bus; allow basic_text to keep reading existing keys
        if (process.platform === "linux" && !process.env.DBUS_SESSION_BUS_ADDRESS) {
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
    clearProviderCooldown(data.providerId)
    return { ok: true }
}

// Dedicated safeStorage key for opt-in Gemini Live STT (main process only, never logged or returned to renderer)
export function getGeminiSttKey(): string {
    const secrets = getStoreValue({ file: "ACCESS", key: "secrets" }) || {}
    const { value, wasPlaintext } = decryptSecret(secrets.geminiSttKey)
    if (wasPlaintext && value) {
        const encrypted = encryptSecret(value)
        if (encrypted) setStoreValue({ file: "ACCESS", key: "secrets", value: { ...secrets, geminiSttKey: encrypted } })
    }
    return value
}

export function getGeminiSttKeyStatus(): { hasKey: boolean; encryptionAvailable: boolean } {
    return { hasKey: Boolean(getGeminiSttKey()), encryptionAvailable: isEncryptionAvailable() }
}

export function setGeminiSttKey(key: string): { ok: boolean; error?: string } {
    const trimmed = String(key || "").trim()
    const secrets = getStoreValue({ file: "ACCESS", key: "secrets" }) || {}
    if (!trimmed) {
        const next = { ...secrets }
        delete next.geminiSttKey
        setStoreValue({ file: "ACCESS", key: "secrets", value: next })
        return { ok: true }
    }
    const encrypted = encryptSecret(trimmed)
    if (!encrypted) return { ok: false, error: "Secure OS keychain encryption is unavailable; key was not saved in plaintext." }
    setStoreValue({ file: "ACCESS", key: "secrets", value: { ...secrets, geminiSttKey: encrypted } })
    return { ok: true }
}

// Dedicated safeStorage key for Team Dashboard Read API v1 (X-Team-Key)
export function getTeamProgrammeKey(): string {
    const secrets = getStoreValue({ file: "ACCESS", key: "secrets" }) || {}
    const { value, wasPlaintext } = decryptSecret(secrets.teamProgrammeKey)
    if (wasPlaintext && value) {
        const encrypted = encryptSecret(value)
        if (encrypted) setStoreValue({ file: "ACCESS", key: "secrets", value: { ...secrets, teamProgrammeKey: encrypted } })
    }
    return value
}

export function getTeamProgrammeKeyStatus(): { hasKey: boolean; encryptionAvailable: boolean } {
    return { hasKey: Boolean(getTeamProgrammeKey()), encryptionAvailable: isEncryptionAvailable() }
}

export function setTeamProgrammeKey(key: string): { ok: boolean; error?: string } {
    const trimmed = String(key || "").trim()
    const secrets = getStoreValue({ file: "ACCESS", key: "secrets" }) || {}
    if (!trimmed) {
        const next = { ...secrets }
        delete next.teamProgrammeKey
        setStoreValue({ file: "ACCESS", key: "secrets", value: next })
        return { ok: true }
    }
    const encrypted = encryptSecret(trimmed)
    if (!encrypted) return { ok: false, error: "Secure OS keychain encryption is unavailable; key was not saved in plaintext." }
    setStoreValue({ file: "ACCESS", key: "secrets", value: { ...secrets, teamProgrammeKey: encrypted } })
    return { ok: true }
}

// Musician Live device key override (x-device-key)
export function getLiveShareKey(): string {
    const secrets = getStoreValue({ file: "ACCESS", key: "secrets" }) || {}
    const { value, wasPlaintext } = decryptSecret(secrets.liveShareKey)
    if (wasPlaintext && value) {
        const encrypted = encryptSecret(value)
        if (encrypted) setStoreValue({ file: "ACCESS", key: "secrets", value: { ...secrets, liveShareKey: encrypted } })
    }
    return value
}

export function getLiveShareKeyStatus(): { hasKey: boolean; encryptionAvailable: boolean } {
    return { hasKey: Boolean(getLiveShareKey()), encryptionAvailable: isEncryptionAvailable() }
}

export function setLiveShareKey(key: string): { ok: boolean; error?: string } {
    const trimmed = String(key || "").trim()
    const secrets = getStoreValue({ file: "ACCESS", key: "secrets" }) || {}
    if (!trimmed) {
        const next = { ...secrets }
        delete next.liveShareKey
        setStoreValue({ file: "ACCESS", key: "secrets", value: next })
        return { ok: true }
    }
    const encrypted = encryptSecret(trimmed)
    if (!encrypted) return { ok: false, error: "Secure OS keychain encryption is unavailable; key was not saved in plaintext." }
    setStoreValue({ file: "ACCESS", key: "secrets", value: { ...secrets, liveShareKey: encrypted } })
    return { ok: true }
}

// Dedicated safeStorage key for user-supplied API.Bible Starter key (NKJV online)
export function getApiBibleKey(): string {
    const secrets = getStoreValue({ file: "ACCESS", key: "secrets" }) || {}
    const { value, wasPlaintext } = decryptSecret(secrets.apiBibleKey)
    if (wasPlaintext && value) {
        const encrypted = encryptSecret(value)
        if (encrypted) setStoreValue({ file: "ACCESS", key: "secrets", value: { ...secrets, apiBibleKey: encrypted } })
    }
    return value
}

export function getApiBibleKeyStatus(): { hasKey: boolean; encryptionAvailable: boolean } {
    return { hasKey: Boolean(getApiBibleKey()), encryptionAvailable: isEncryptionAvailable() }
}

export function setApiBibleKey(key: string): { ok: boolean; error?: string } {
    const trimmed = String(key || "").trim()
    const secrets = getStoreValue({ file: "ACCESS", key: "secrets" }) || {}
    if (!trimmed) {
        const next = { ...secrets }
        delete next.apiBibleKey
        setStoreValue({ file: "ACCESS", key: "secrets", value: next })
        return { ok: true }
    }
    const encrypted = encryptSecret(trimmed)
    if (!encrypted) return { ok: false, error: "Secure OS keychain encryption is unavailable; key was not saved in plaintext." }
    setStoreValue({ file: "ACCESS", key: "secrets", value: { ...secrets, apiBibleKey: encrypted } })
    return { ok: true }
}
