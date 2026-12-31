import type { LLMCompletionOptions } from "../../../../types/ai/Ai"
import { fetchRequest } from "../../../utils/requests"
import { APIModel, type ModelOption } from "./APIProvider"

const API_BASE = "https://generativelanguage.googleapis.com/v1beta/models"

class GoogleProvider extends APIModel {
    readonly id = "google"
    readonly fallbackModel = "gemini-flash-latest"
    private readonly altModel = "gemini-3.5-flash-lite"

    private getHeaders(apiKey: string) {
        return { "x-goog-api-key": apiKey, "content-type": "application/json" }
    }

    private cleanSchema(schema: any): any {
        if (Array.isArray(schema)) return schema.map((s) => this.cleanSchema(s))
        if (!schema || typeof schema !== "object") return schema

        const { additionalProperties, ...rest } = schema
        return Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, this.cleanSchema(v)]))
    }

    async fetchModels(apiKey: string): Promise<ModelOption[]> {
        if (!apiKey) return []
        try {
            const { data } = await fetchRequest(API_BASE, {
                headers: this.getHeaders(apiKey),
                timeout: this.REQUEST_TIMEOUT
            })
            return (Array.isArray(data?.models) ? data.models : [])
                .filter((m: any) => m.supportedGenerationMethods?.includes("generateContent"))
                .map((m: any) => ({
                    id: typeof m.name === "string" ? m.name.replace(/^models\//, "") : m.name,
                    name: m.displayName || m.name
                }))
        } catch {
            return []
        }
    }

    async testConnection(apiKey: string, model: string) {
        const key = (apiKey || "").trim()
        if (!key) return { ok: false as const, error: "Missing API key" }

        const probe = { prompt: "Reply OK", maxTokens: 256, temperature: 0 }
        try {
            await this.complete(key, model || this.fallbackModel, probe)
            return { ok: true as const }
        } catch (err: any) {
            const msg = this.toLLMError(err).message
            if (!model && /model not found|not found|404|unsupported/i.test(msg)) {
                try {
                    await this.complete(key, this.altModel, probe)
                    return { ok: true as const }
                } catch (altErr: any) {
                    return { ok: false as const, error: this.toLLMError(altErr).message }
                }
            }
            return { ok: false as const, error: msg }
        }
    }

    async complete(apiKey: string, model: string, options: LLMCompletionOptions): Promise<string> {
        const targetModel = model || this.fallbackModel
        const isModern = !/^gemini-[12]\./.test(targetModel)
        const generationConfig: any = {
            temperature: options.temperature ?? 0,
            maxOutputTokens: options.maxTokens ?? (isModern ? 4096 : 1024)
        }
        if (/^gemini-2\.5/.test(targetModel))
            generationConfig.thinkingConfig = {
                thinkingBudget: /pro/.test(targetModel) ? 128 : 0
            }
        if (options.jsonSchema) {
            generationConfig.responseMimeType = "application/json"
            generationConfig.responseSchema = this.cleanSchema(options.jsonSchema)
        }

        const body: any = {
            contents: [{ role: "user", parts: [{ text: options.prompt }] }],
            generationConfig
        }
        if (options.systemPrompt) {
            body.systemInstruction = { parts: [{ text: options.systemPrompt }] }
        }

        try {
            const { data } = await fetchRequest(`${API_BASE}/${encodeURIComponent(targetModel)}:generateContent`, {
                method: "POST",
                body,
                headers: this.getHeaders(apiKey),
                timeout: options.timeout ?? this.REQUEST_TIMEOUT,
                signal: options.signal
            })

            if (data?.promptFeedback?.blockReason) throw new Error(`Request was refused by the model: ${data.promptFeedback.blockReason}`)

            const candidate = data?.candidates?.[0]
            if (candidate?.finishReason === "SAFETY") throw new Error("Request was refused by the model due to safety reasons")

            const parts = candidate?.content?.parts
            if (!Array.isArray(parts) && candidate?.finishReason === "MAX_TOKENS") {
                throw new Error("The model spent its whole token budget without producing an answer (finishReason MAX_TOKENS)")
            }

            return Array.isArray(parts) ? parts.map((p: any) => p?.text || "").join("") : ""
        } catch (err) {
            throw this.toLLMError(err)
        }
    }
}

export const googleProvider = new GoogleProvider()
