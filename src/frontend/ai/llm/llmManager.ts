import { get, writable, type Writable } from "svelte/store"
import type { AIProviderId, AiKeyStatus, CliAccountStatus, MatchResult } from "../../../types/ai/Ai"
import { Main } from "../../../types/IPC/Main"
import { requestMain } from "../../IPC/main"
import { activePopup, ai } from "../../stores"
import { newToast } from "../../utils/common"
import { outputLive } from "../../utils/updateStatus"
import { getEditItems } from "../../components/edit/scripts/itemHelpers"
import { CHAT_RESPONSE_SCHEMA, CHAT_SYSTEM_PROMPT, getSlideChatSystemPrompt, SLIDE_CHAT_RESPONSE_SCHEMA, STT_CONTROLLER_PROMPT, STT_CONTROLLER_SCHEMA } from "./prompts"
import type { AssistantAction } from "../manager/ChatAction"

export interface ChatMessage {
    id: string
    role: "user" | "assistant" | "system"
    content: string
    timestamp: number
    action?: AssistantAction
}

export interface ChatSendOptions {
    systemPrompt?: string
    jsonSchema?: any
}

export const chatSessions: Writable<Record<string, ChatMessage[]>> = writable({})
export const lastProviderUsed: Writable<{ provider?: AIProviderId; model?: string; switchedFrom?: AIProviderId }> = writable({})
export const aiAccountStatus: Writable<CliAccountStatus[]> = writable([])
export const aiKeyStatus: Writable<AiKeyStatus> = writable({
    google: false,
    openrouter: false,
    anthropic: false,
    openai: false,
    connected: false,
    hasPaidKey: false,
    encryptionAvailable: true
})

export async function refreshAiAccounts(): Promise<CliAccountStatus[]> {
    const res = await requestMain(Main.AI_ACCOUNTS_STATUS)
    if (Array.isArray(res)) aiAccountStatus.set(res)
    return get(aiAccountStatus)
}

export async function refreshAiKeyStatus(): Promise<AiKeyStatus> {
    const [res] = await Promise.all([requestMain(Main.AI_KEY_STATUS), refreshAiAccounts().catch(() => [])])
    if (res) aiKeyStatus.set(res)
    return get(aiKeyStatus)
}

// M9: Never open the Connect AI modal while output is live
export function openAiConnectSafely(): boolean {
    if (get(outputLive)) {
        newToast("Output is live. Pause or stop live output before opening Connect AI.")
        return false
    }
    activePopup.set("ai_connect")
    return true
}

interface LLMRequestOptions {
    systemPrompt?: string
    prompt: string
    jsonSchema?: any
    temperature?: number
    maxTokens?: number
    messages?: Array<{ role: string; content: string }>
}

let llmManager: LLMManager | null = null

export function getLLMManager(): LLMManager | null {
    // H2: Unset, "none", or legacy "ollama" stays OFF (no cloud speech/LLM calls) until the user explicitly chooses a cloud provider
    const raw = get(ai).llm?.provider
    const model = get(ai).llm?.model || ""
    if (!raw || raw === "none" || raw === "ollama") return null
    const provider = raw as AIProviderId

    if (llmManager && (llmManager.providerId !== provider || llmManager.model !== model)) {
        llmManager.stop()
        llmManager = null
    }

    if (!llmManager) llmManager = new LLMManager(provider, model)

    return llmManager
}

export class LLMManager {
    providerId: AIProviderId
    model: string

    constructor(providerId: AIProviderId, model: string) {
        this.providerId = providerId
        this.model = model
    }

    private retryTimeout: ReturnType<typeof setTimeout> | null = null
    private isRequesting = false
    async request<T>(options: LLMRequestOptions): Promise<T | null> {
        if (this.isRequesting) return null
        this.isRequesting = true

        if (this.retryTimeout) {
            clearTimeout(this.retryTimeout)
            this.retryTimeout = null
        }

        try {
            const data = { providerId: this.providerId, model: this.model, options }
            const response = await requestMain(Main.AI_LLM_COMPLETE, data, undefined, 60000)

            if (response?.providerUsed) {
                lastProviderUsed.set({ provider: response.providerUsed, model: response.modelUsed, switchedFrom: response.switchedFrom })
            }

            if (response?.error || !response?.text) {
                if (response?.error) console.error("LLM error:", response.error)
                return null
            }

            return JSON.parse(response.text) as T
        } catch (error: any) {
            console.error("LLM request failed:", error?.message || error)
            return null
        } finally {
            this.isRequesting = false
        }
    }

    stop() {
        if (this.retryTimeout) clearTimeout(this.retryTimeout)
        this.retryTimeout = null
        this.isRequesting = false
    }

    // --- STT Match Detection ---

    private readonly MIN_NEW_WORDS = 15
    private accumulatedNewWords = 0
    private requestInProgress: boolean = false
    async detectMatch(chunk: { chunkWithOverlap: string; newWordsCount: number }): Promise<MatchResult | null> {
        const { chunkWithOverlap, newWordsCount } = chunk
        if (!chunkWithOverlap) return null

        this.accumulatedNewWords += newWordsCount
        if (this.requestInProgress) return null
        if (this.accumulatedNewWords < this.MIN_NEW_WORDS) return null

        this.accumulatedNewWords = 0
        this.requestInProgress = true

        const result = await this.request<MatchResult>({
            systemPrompt: STT_CONTROLLER_PROMPT,
            jsonSchema: STT_CONTROLLER_SCHEMA,
            prompt: chunkWithOverlap
        })

        this.requestInProgress = false

        if (!result?.content) return null
        return result
    }

    // --- Chat Helper ---

    getHistory(sessionKey: string = "default"): ChatMessage[] {
        return getChatHistory(sessionKey)
    }

    clearHistory(sessionKey: string = "default"): void {
        clearChatHistory(sessionKey)
    }

    addMessage(sessionKey: string, role: ChatMessage["role"], content: string, action?: AssistantAction): ChatMessage {
        return addChatMessage(sessionKey, role, content, action)
    }

    private readonly DEBUG_MODE = false
    async sendMessage(sessionKeyOrPrompt: string, promptOrOptions?: string | ChatSendOptions, maybeOptions?: ChatSendOptions): Promise<ChatMessage | null> {
        let sessionKey = "default"
        let prompt = ""
        let options: ChatSendOptions = {}

        if (typeof promptOrOptions === "string") {
            sessionKey = sessionKeyOrPrompt
            prompt = promptOrOptions
            options = maybeOptions || {}
        } else {
            prompt = sessionKeyOrPrompt
            options = promptOrOptions || {}
        }

        const trimmed = prompt.trim()
        if (!trimmed) return null

        if (this.DEBUG_MODE) console.log(`[CHAT:${sessionKey}] Sending message:`, trimmed)

        this.addMessage(sessionKey, "user", trimmed)

        const currentHistory = this.getHistory(sessionKey)
        const messages = currentHistory.map(({ role, content, action }) => {
            if (role === "assistant" && action?.data?.items) {
                return {
                    role,
                    content: JSON.stringify({ content, items: action.data.items })
                }
            }
            return { role, content }
        })
        const systemPrompt =
            options.systemPrompt ||
            (sessionKey.startsWith("overlay")
                ? getSlideChatSystemPrompt("overlay", getEditItems())
                : sessionKey.startsWith("template")
                  ? getSlideChatSystemPrompt("template", getEditItems())
                  : sessionKey.includes("slide")
                    ? getSlideChatSystemPrompt("slide", getEditItems())
                    : CHAT_SYSTEM_PROMPT)

        const isSlideTarget = sessionKey.startsWith("overlay") || sessionKey.startsWith("template") || sessionKey.includes("slide")
        const defaultSchema = isSlideTarget ? SLIDE_CHAT_RESPONSE_SCHEMA : CHAT_RESPONSE_SCHEMA

        const rawResponse = await this.request<any>({
            systemPrompt,
            jsonSchema: options.jsonSchema || defaultSchema,
            prompt: trimmed,
            messages
        })

        if (!rawResponse) return null

        let content = rawResponse.content || rawResponse.text || rawResponse.response || ""
        content = content.replace(/\s*content\s*$/i, "").trim()

        let action: AssistantAction | undefined = rawResponse.action?.type && rawResponse.action?.data ? (rawResponse.action as AssistantAction) : undefined

        if (!action && Array.isArray(rawResponse.items) && rawResponse.items.length > 0) {
            action = {
                type: "APPLY_TO_SLIDE",
                data: {
                    items: rawResponse.items
                }
            }
        }

        if (!content) {
            content = action ? `Apply changes to ${sessionKey.startsWith("overlay") ? "overlay" : sessionKey.startsWith("template") ? "template" : "slide"}?` : "Incorrect response format received. Try again!"
        }

        return this.addMessage(sessionKey, "assistant", content, action)
    }
}

// CHAT

export function getChatHistory(sessionKey: string = "default"): ChatMessage[] {
    return get(chatSessions)[sessionKey] || []
}

export function clearChatHistory(sessionKey: string = "default"): void {
    chatSessions.update((sessions) => {
        delete sessions[sessionKey]
        return sessions
    })
}

export function addChatMessage(sessionKey: string, role: ChatMessage["role"], content: string, action?: AssistantAction): ChatMessage {
    const message: ChatMessage = {
        id: crypto.randomUUID(),
        role,
        content,
        timestamp: Date.now(),
        ...(action ? { action } : {})
    }

    chatSessions.update((sessions) => {
        const history = sessions[sessionKey] || []
        return { ...sessions, [sessionKey]: [...history, message] }
    })

    return message
}
