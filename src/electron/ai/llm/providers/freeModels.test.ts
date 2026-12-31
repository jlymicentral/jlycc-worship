import { describe, expect, it } from "vitest"
import { BUNDLED_FREE_MODELS, firstAnswer, pickFreeModels } from "./freeModels"

const model = (id: string, params: string[], context = 1000) => ({ id, supported_parameters: params, context_length: context })

describe("free models", () => {
    it("takes only free models that can answer in JSON, at most ten, and has a spare list", () => {
        const list = [model("a:free", ["response_format"], 9000), model("b:free", ["structured_outputs"]), model("paid", ["structured_outputs"]), model("c:free", ["tools"])]
        expect(pickFreeModels(list)).toEqual(["b:free", "a:free"])
        expect(pickFreeModels(Array.from({ length: 15 }, (_, i) => model(`m${i}:free`, ["response_format"])))).toHaveLength(10)
        expect(pickFreeModels(undefined)).toEqual(BUNDLED_FREE_MODELS)
    })

    it("goes on past a busy model and a reply that is not JSON", async () => {
        const asked: string[] = []
        const replies: Record<string, string> = { b: "sure, here you go", c: '```json\n{"ok":true}\n```' }
        const text = await firstAnswer(
            ["a", "b", "c", "d"],
            async (id) => {
                asked.push(id)
                if (id === "a") throw new Error("Quota or rate limit exceeded")
                return replies[id]
            },
            true,
            10000
        )
        expect([text, asked]).toEqual(['{"ok":true}', ["a", "b", "c"]])
    })

    it("stops at once on a bad key", async () => {
        const asked: string[] = []
        await expect(
            firstAnswer(
                ["a", "b"],
                async (id) => {
                    asked.push(id)
                    throw new Error("Invalid API key")
                },
                false,
                10000
            )
        ).rejects.toThrow("Invalid API key")
        expect(asked).toEqual(["a"])
    })
})
