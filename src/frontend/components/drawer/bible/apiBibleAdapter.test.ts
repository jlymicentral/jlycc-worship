import { describe, expect, it, vi } from "vitest"

vi.mock("../../../stores", () => {
    let value: any = { "api-bible-nkjv": { api: true, customName: "My NKJV" } }
    return { scriptures: { update: (fn: any) => (value = fn(value)), read: () => value } }
})
vi.mock("../../../IPC/main", () => ({ requestMain: vi.fn(async () => ({ ok: true, verses: [{ number: 1, text: "In the beginning" }] })) }))

import * as stores from "../../../stores"
import { createApiBibleInstance, registerOnlineBibles } from "./apiBibleAdapter"

describe("online Bible adapter", () => {
    // the Scripture panel calls these on any loaded Bible; a missing one crashed it
    it("reads like a local Bible, with chapter text from the API", async () => {
        const bible = await createApiBibleInstance("api-bible-nkjv")
        expect(bible.getBooksData()).toHaveLength(66)
        expect(bible.bookSearch("John 3:16")).toMatchObject({ book: 43, chapter: 3, verses: [16] })
        expect(bible.textSearch("beginning")).toEqual([])
        const chapter = await (await bible.getBook(1)).getChapter(1)
        expect(chapter.getVerse(1).getHTML()).toBe("In the beginning")
    })

    it("keeps the operator's own name when the key is checked again", () => {
        registerOnlineBibles([{ id: "api-bible-nkjv" } as any])
        expect((stores.scriptures as any).read()["api-bible-nkjv"].customName).toBe("My NKJV")
    })
})
