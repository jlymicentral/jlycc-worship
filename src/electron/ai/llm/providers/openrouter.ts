import type { LLMCompletionOptions } from "../../../../types/ai/Ai"
import { fetchRequest } from "../../../utils/requests"
import { APIModel, buildMessages, type ModelOption } from "./APIProvider"
import { BUNDLED_FREE_MODELS, firstAnswer, pickFreeModels } from "./freeModels"

const API_URL = "https://openrouter.ai/api/v1/chat/completions"
const MODELS_URL = "https://openrouter.ai/api/v1/models"
const KEY_URL = "https://openrouter.ai/api/v1/key"
const LIST_MS = 60 * 60 * 1000
const BUDGET_MS = 30_000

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

    // asks only whether the key is good: no model is run and no free request is used up
    async testConnection(apiKey: string, _model: string) {
        const key = (apiKey || "").trim()
        if (!key) return { ok: false as const, error: "Missing API key" }
        return this.testEndpoint(KEY_URL, this.getHeaders(key))
    }

    private cached: { at: number; models: string[] } | null = null
    private async freeModels() {
        if (this.cached && Date.now() - this.cached.at < LIST_MS) return this.cached.models
        try {
            const { data } = await fetchRequest(MODELS_URL, { timeout: 6000 })
            this.cached = { at: Date.now(), models: pickFreeModels(data?.data) }
            return this.cached.models
        } catch {
            return BUNDLED_FREE_MODELS
        }
    }

    async complete(apiKey: string, model: string, options: LLMCompletionOptions): Promise<string> {
        if (model && model !== this.fallbackModel) return this.ask(apiKey, model, options, this.REQUEST_TIMEOUT)
        return firstAnswer(await this.freeModels(), (next, msLeft) => this.ask(apiKey, next, options, Math.min(this.REQUEST_TIMEOUT, msLeft)), !!options.jsonSchema, options.timeout ?? BUDGET_MS, options.signal)
    }

    private async ask(apiKey: string, model: string, options: LLMCompletionOptions, timeout: number): Promise<string> {
        const body: any = {
            model,
            temperature: options.temperature ?? 0,
            // room for models that think before they answer
            max_tokens: Math.max(4096, options.maxTokens ?? 0),
            messages: buildMessages(options)
        }
        if (options.jsonSchema) {
            body.response_format = {
                type: "json_schema",
                // not strict: strict mode refuses a schema with optional fields
                json_schema: { name: "response_schema", strict: false, schema: options.jsonSchema }
            }
        }

        try {
            const { data } = await fetchRequest(API_URL, {
                method: "POST",
                body,
                headers: this.getHeaders(apiKey),
                timeout,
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
