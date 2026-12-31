// Which free OpenRouter models to try, in order. Free ids come and go, so the live list wins and the bundled one is the spare. Pure.

// from https://openrouter.ai/api/v1/models on 2026-12-30: free and able to answer in JSON
export const BUNDLED_FREE_MODELS = ["z-ai/glm-5.3:free", "nvidia/nemotron-3.5-super-vl:free", "particle-ai/particle-1:free", "prime-intellect/intellect-4:free", "~z-ai/glm-latest:free", "google/gemma-4-31b-it:free", "google/gemma-4-26b-a4b-it:free", "recursive/flint-v1.1:free", "~recursive/flint-latest:free", "liquid/lfm-3-1.7b:free"]

/** Up to ten free text models that take a response format, those that follow a schema first, bigger before smaller. */
export function pickFreeModels(list: any): string[] {
    const usable = (Array.isArray(list) ? list : []).filter((m: any) => typeof m?.id === "string" && m.id.endsWith(":free") && (m.architecture?.output_modalities || ["text"]).includes("text") && (m.supported_parameters?.includes("structured_outputs") || m.supported_parameters?.includes("response_format")))
    const rank = (m: any) => (m.supported_parameters.includes("structured_outputs") ? 1e9 : 0) + (m.context_length || 0)
    const picked = usable.sort((a: any, b: any) => rank(b) - rank(a)).map((m: any) => m.id as string)
    return (picked.length ? picked : BUNDLED_FREE_MODELS).slice(0, 10)
}

// a wrong key or an empty balance fails the same way on every model
const SAME_FOR_ALL = /invalid api key|access denied|\b40[123]\b|insufficient credits/i

/** Tries each model until one answers. With a schema the answer must be JSON, else the next one is asked. */
export async function firstAnswer(models: string[], ask: (model: string, msLeft: number) => Promise<string>, wantsJson: boolean, budgetMs: number, signal?: AbortSignal, now: () => number = Date.now) {
    const end = now() + budgetMs
    let last: Error = new Error("No free model answered. Try again in a minute.")
    for (const model of models) {
        if (signal?.aborted || now() >= end) break
        try {
            let text = (await ask(model, end - now())).trim()
            if (wantsJson) {
                text = text.replace(/^```(?:json)?\s*|\s*```$/g, "")
                JSON.parse(text)
            }
            if (text) return text
        } catch (err: any) {
            last = err instanceof SyntaxError ? last : err
            if (SAME_FOR_ALL.test(String(err?.message))) break
        }
    }
    throw last
}
