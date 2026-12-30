import fs from "fs"
import os from "os"
import path from "path"
import { afterAll, describe, expect, it } from "vitest"
import yazl from "yazl"
import { MAX_SHOW_BYTES } from "./onlineSongs"
import { nextSongPack, queueSongPacks, readSongPack } from "./songPack"

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mwpack-"))
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

// made-up songs only
const show = (line: string) => JSON.stringify({ name: "Inner Title", slides: { a: { group: "Verse", items: [{ lines: [{ text: [{ value: line }] }] }] } } })

async function pack(files: Record<string, string>, edit?: (zip: Buffer) => Buffer) {
    const zip = new yazl.ZipFile()
    for (const [name, content] of Object.entries(files)) zip.addBuffer(Buffer.from(content), name)
    zip.end()
    const chunks: Buffer[] = []
    for await (const chunk of zip.outputStream) chunks.push(chunk as Buffer)
    const file = path.join(dir, `${Math.random().toString(36).slice(2)}.mwpack`)
    fs.writeFileSync(file, edit ? edit(Buffer.concat(chunks)) : Buffer.concat(chunks))
    return file
}

describe("readSongPack", () => {
    it("reads .show entries, named after the file, and counts the rest as invalid", async () => {
        const file = await pack({
            "Mock Harbor.show": show("one"),
            "set/Mock Meadow.show": show("two"),
            "notes.txt": "no",
            "Broken.show": "{",
            "Huge.show": " ".repeat(MAX_SHOW_BYTES + 1),
            "__MACOSX/._Mock Harbor.show": "junk"
        })
        const res = await readSongPack(file)
        expect(res.songs?.map((s) => [s.name, s.show.name])).toEqual([
            ["Mock Harbor", "Mock Harbor"],
            ["Mock Meadow", "Mock Meadow"]
        ])
        expect(res.invalid).toBe(3)
    })

    it("rejects a pack with a path that leaves the archive", async () => {
        // yazl refuses to write "../", so rename the entry in the finished zip
        const file = await pack({ "xx/evil.show": show("x") }, (zip) => Buffer.from(zip.toString("latin1").replaceAll("xx/evil", "../evil"), "latin1"))
        expect((await readSongPack(file)).error).toBeTruthy()
    })

    it("rejects a file that is not a zip", async () => {
        const file = path.join(dir, "text.mwpack")
        fs.writeFileSync(file, "not a zip")
        expect((await readSongPack(file)).error).toBeTruthy()
    })
})

describe("queueSongPacks", () => {
    it("keeps only .mwpack launch arguments, resolved from the caller's folder", () => {
        expect(queueSongPacks(["--no-sandbox", ".", "Sunday.MWPACK", "-p=x.mwpack"], dir)).toBe(1)
        expect(nextSongPack()).toBe(path.join(dir, "Sunday.MWPACK"))
        expect(nextSongPack()).toBeUndefined()
    })
})
