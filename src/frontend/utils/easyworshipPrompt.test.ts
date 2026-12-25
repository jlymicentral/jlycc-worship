import fs from "fs"
import { describe, expect, it } from "vitest"

// Confirm.svelte reads yes/no as translation keys; plain text shows on the button as "[Import]"
describe("EasyWorship prompt buttons", () => {
    it("uses keys that exist in en.json", () => {
        const source = fs.readFileSync("src/frontend/utils/easyworshipPrompt.ts", "utf8")
        const lang = JSON.parse(fs.readFileSync("public/lang/en.json", "utf8"))
        const keys = [...source.matchAll(/(?:yes|no): "([^"]*)"/g)].map((m) => m[1])
        expect(keys).toHaveLength(2)
        for (const key of keys) expect(key.split(".").reduce((o, k) => o?.[k], lang), key).toBeTruthy()
    })
})
