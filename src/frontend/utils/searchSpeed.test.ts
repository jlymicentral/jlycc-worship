import { describe, expect, it, vi } from "vitest"
import { writable } from "svelte/store"

const words = "grace holy lord jesus sing praise glory mercy love faith hope river mountain light heaven king savior worship forever name".split(" ")
const line = (n: number) => Array.from({ length: 7 }, (_, i) => words[(n * 7 + i * 3) % words.length]).join(" ")
const cache: { [id: string]: string } = {}
const shows = Array.from({ length: 1400 }, (_, i) => {
    cache["s" + i] = Array.from({ length: 24 }, (_, j) => line(i + j)).join(". ")
    return { id: "s" + i, name: `Song ${i} ${words[i % words.length]}`, category: "song" } as any
})

vi.mock("../stores", () => ({ categories: writable({}), drawerTabsData: writable({}), textCache: writable(cache) }))
vi.mock("../components/helpers/array", () => ({ sortObjectNumbers: (a: any[]) => a.sort((x, y) => y.match - x.match) }))
vi.mock("../converters/txt", () => ({ similarity: (a: string, b: string) => (a === b ? 1 : 0) }))

describe("search over a large library", () => {
    it("answers a title or lyric line quickly with 1400 songs", async () => {
        const { showSearch } = await import("./search")
        showSearch("warm up", shows)
        for (const query of ["song 700", line(3), "holy lord jesus", "gracee mercy"]) {
            const start = performance.now()
            const found = showSearch(query, shows)
            const ms = performance.now() - start
            console.log(`${query.slice(0, 30)}: ${found.length} hits in ${ms.toFixed(0)} ms`)
            expect(ms).toBeLessThan(500)
        }
    })
})
