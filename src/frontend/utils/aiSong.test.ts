import { describe, expect, it, vi } from "vitest"

const m = vi.hoisted(() => ({ converted: [] as any[], answer: null as any, asked: 0 }))
vi.mock("../converters/txt", () => ({ convertText: (a: any) => (m.converted.push(a), { id: "x", show: { name: a.name } }) }))
vi.mock("../IPC/main", () => ({ requestMain: async () => (m.asked++, m.answer) }))

import { approveDraft, findOnWeb } from "./aiSong"

const saves = () => m.converted.filter((a) => !a.returnData)

describe("Use AI", () => {
    it("previews without saving, and saves only on approve", async () => {
        m.answer = { title: "T", artist: "A", lyrics: "[Verse]\n1\n2", source: "https://example.org/t" }
        const draft = await findOnWeb("t")
        expect(draft.error).toBeUndefined()
        expect(draft.draft).toMatchObject({ name: "T", artist: "A", lyrics: "[Verse]\n1\n2", source: "https://example.org/t" })
        expect(m.converted).toHaveLength(1)
        expect(saves()).toHaveLength(0)

        approveDraft(draft.draft!)
        expect(saves()).toHaveLength(1)
        // exactly what was previewed, with the source kept
        expect(saves()[0].text).toBe(m.converted[0].text)
        expect(saves()[0].text).toBe("Artist=A\n\n[Verse]\n1\n2\n\nhttps://example.org/t")
        expect(saves()[0].category).toBe("song")
    })

    it("reports failures and never saves", async () => {
        m.converted.length = 0
        for (const answer of [undefined, { error: "no" }]) {
            m.answer = answer
            expect((await findOnWeb("t")).error).toBeTruthy()
        }
        expect(m.converted).toHaveLength(0)
    })
})
