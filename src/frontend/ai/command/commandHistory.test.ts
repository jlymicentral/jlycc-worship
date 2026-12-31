import { get } from "svelte/store"
import { describe, expect, it } from "vitest"
import { addCommandEntry, commandHistory, hideSecrets, MAX_ENTRIES } from "./commandHistory"

describe("command history", () => {
    it("keeps the newest entries, up to the cap", () => {
        for (let i = 0; i < MAX_ENTRIES + 5; i++) addCommandEntry("you", `next ${i}`)
        const list = get(commandHistory)
        expect(list).toHaveLength(MAX_ENTRIES)
        expect(list[list.length - 1].text).toBe(`next ${MAX_ENTRIES + 4}`)
    })

    it("hides keys and codes", () => {
        const made = ["sk-mock1234567890", "AIza" + "x".repeat(35), "a1B2".repeat(10), "123456"]
        for (const secret of made) expect(hideSecrets(`code ${secret} here`)).toBe("code ••• here")
        expect(hideSecrets("John 3:16, countdown 5")).toBe("John 3:16, countdown 5")
    })

    it("retains long pasted lyrics (>4000 chars) up to 20000 chars (qa-0930e LOW #3)", () => {
        const longLyrics = Array.from({ length: 120 }, (_, i) => `Verse line ${i + 1}: O praise the Lord forevermore and sing`).join("\n")
        expect(longLyrics.length).toBeGreaterThan(5000)
        addCommandEntry("you", longLyrics)
        const list = get(commandHistory)
        expect(list[list.length - 1].text).toBe(longLyrics)
    })
})
