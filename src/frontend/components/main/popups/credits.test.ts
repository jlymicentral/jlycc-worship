import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { CREDITS, TRADEMARKS } from "./credits"

const file = (path: string) => readFileSync(new URL(`../../../../../${path}`, import.meta.url), "utf8")

describe("licence notices", () => {
    it("NOTICE keeps every credit and ships with the app", () => {
        const notice = file("NOTICE")
        for (const text of [...CREDITS.flatMap((c) => [c.name, c.url]), ...TRADEMARKS, "Kristoffer Vassbø", "no warranty"]) expect(notice, text).toContain(text)
        expect(file("config/building/electron-builder.yaml")).toMatch(/extraResources:[\s\S]*- NOTICE/)
    })

    it("About is name and version only", () => {
        const about = file("src/frontend/components/main/popups/About.svelte")
        for (const text of ["Vassb", "FreeShow", "http", "Link"]) expect(about, text).not.toContain(text)
    })
})
