import { describe, expect, it } from "vitest"
import { buildSemanticIndex, createSemanticIndex } from "./semanticMatch"
import { runInSlices } from "./slices"
import { buildQuoteIndex, createQuoteIndex } from "./voice"

const word = (n: number) => `w${n % 977}`
const verses = Array.from({ length: 4000 }, (_, i) => ({ book: 1, chapter: 1 + (i % 50), verse: 1 + (i % 30), text: Array.from({ length: 20 }, (_, k) => word(i * 7 + k * 13 + Math.floor(i / 977))).join(" ") }))

describe("Bible index built in slices", () => {
    it("lets other work run while it builds, and matches the same", async () => {
        let ticks = 0
        const timer = setInterval(() => ticks++, 0)
        const quotes = await runInSlices(buildQuoteIndex(verses), 1)
        const semantic = await runInSlices(buildSemanticIndex(verses), 1)
        clearInterval(timer)
        expect(ticks).toBeGreaterThan(1)

        const said = verses[1234].text.split(" ")
        expect(quotes(said)).toEqual(createQuoteIndex(verses)(said))
        expect(semantic.searchMeaning(verses[1234].text)).toEqual(createSemanticIndex(verses).searchMeaning(verses[1234].text))
    })
})
