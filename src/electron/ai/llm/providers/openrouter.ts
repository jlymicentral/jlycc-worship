import type { LLMCompletionOptions } from "../../../../types/ai/Ai"
import { fetchRequest } from "../../../utils/requests"
import { APIModel, buildMessages, type ModelOption } from "./APIProvider"

const API_URL = "https://openrouter.ai/api/v1/chat/completions"
const MODELS_URL = "https://openrouter.ai/api/v1/models"

export const OPENROUTER_DEFAULT_MODEL = "openrouter/free"

class OpenRouterProvider extends APIModel {
    readonly id = "openrouter"
    readonly fallbackModel = OPENROUTER_DEFAULT_MODEL

    private getHeaders(apiKey: string) {
        return {
            Authorization: `Bearer ${apiKey}`,
            "content-type": "application/json",
            "HTTP-Referer": "https://myworship.jlycc.org",
            "X-Title": "My Worship"
        }
    }

    async fetchModels(apiKey: string): Promise<ModelOption[]> {
        const base: ModelOption[] = [{ id: OPENROUTER_DEFAULT_MODEL, name: "OpenRouter Free (Auto)", recommended: true }]
        if (!apiKey) return base
        try {
            const { data } = await fetchRequest(MODELS_URL, { headers: this.getHeaders(apiKey), timeout: this.REQUEST_TIMEOUT })
            const extras = (Array.isArray(data?.data) ? data.data : [])
                .filter((m: any) => typeof m?.id === "string" && m.id.endsWith(":free"))
                .slice(0, 20)
                .map((m: any) => ({ id: m.id, name: m.name || m.id }))
            return [...base, ...extras]
        } catch {
            return base
        }
    }

    async testConnection(apiKey: string, model: string) {
        const key = (apiKey || "").trim()
        if (!key) return { ok: false as const, error: "Missing API key" }
        try {
            await this.complete(key, model || this.fallbackModel, { prompt: "Reply OK", maxTokens: 32, temperature: 0 })
            return { ok: true as const }
        } catch (err: any) {
            return { ok: false as const, error: this.toLLMError(err).message }
        }
    }

    async complete(apiKey: string, model: string, options: LLMCompletionOptions): Promise<string> {
        const body: any = {
            model: model || this.fallbackModel,
            temperature: options.temperature ?? 0,
            max_tokens: options.maxTokens ?? 1024,
            messages: buildMessages(options)
        }
        if (options.jsonSchema) {
            body.response_format = {
                type: "json_schema",
                json_schema: { name: "response_schema", strict: true, schema: options.jsonSchema }
            }
        }

        try {
            const { data } = await fetchRequest(API_URL, {
                method: "POST",
                body,
                headers: this.getHeaders(apiKey),
                timeout: this.REQUEST_TIMEOUT,
                signal: options.signal
            })
            const choice = data?.choices?.[0]
            if (choice?.message?.refusal) throw new Error(`Request was refused by the model: ${choice.message.refusal}`)
            return choice?.message?.content || ""
        } catch (err) {
            throw this.toLLMError(err)
        }
    }
}

export const openrouterProvider = new OpenRouterProvider()
