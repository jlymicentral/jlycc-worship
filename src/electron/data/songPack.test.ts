import fs from "fs"
import os from "os"
import path from "path"
import { afterAll, describe, expect, it, vi } from "vitest"
import yauzl from "yauzl"
import yazl from "yazl"
import { MAX_SHOW_BYTES } from "./onlineSongs"
import { keepSongPack, listSongPacks, nextSongPack, queueSongPacks, readPackSong, readPackSongs } from "./songPack"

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

const kept = () => fs.mkdtempSync(path.join(dir, "kept-"))

describe("song packs", () => {
    it("lists titles from file names, keeps them without the original file, and reads one song", async () => {
        const file = await pack({
            "Mock Meadow.show": "{", // not opened while listing
            "set/Mock Harbor.show": show("one"),
            "notes.txt": "no",
            "Huge.show": " ".repeat(MAX_SHOW_BYTES + 1),
            "__MACOSX/._Mock Harbor.show": "junk"
        })
        const folder = kept()
        expect(await keepSongPack(file, folder)).toEqual({})
        fs.rmSync(file)

        const songs = await listSongPacks(folder)
        expect(songs.map((s) => [s.name, s.entry])).toEqual([
            ["Mock Harbor", "set/Mock Harbor.show"],
            ["Mock Meadow", "Mock Meadow.show"]
        ])

        // several at once, a broken one does not stop the others
        const many = await readPackSongs(folder, songs[0].pack!, [songs[1].entry!, songs[0].entry!])
        expect([many[songs[0].entry!].show?.name, !!many[songs[1].entry!].error]).toEqual(["Mock Harbor", true])

        const one = await readPackSong(folder, songs[0].pack!, songs[0].entry!)
        expect(one.show?.name).toBe("Mock Harbor")
        expect(one.preview?.slides[0].lines).toEqual(["one"])
        expect((await readPackSong(folder, songs[1].pack!, songs[1].entry!)).error).toBeTruthy()
        expect((await readPackSong(folder, songs[0].pack!, "notes.txt")).error).toBeTruthy()
    })

    it("rejects a pack with a path that leaves the archive", async () => {
        // yazl refuses to write "../", so rename the entry in the finished zip
        const file = await pack({ "xx/evil.show": show("x") }, (zip) => Buffer.from(zip.toString("latin1").replaceAll("xx/evil", "../evil"), "latin1"))
        const folder = kept()
        expect((await keepSongPack(file, folder)).error).toBeTruthy()
        expect(await listSongPacks(folder)).toEqual([])
    })

    it("closes the zip when an entry cannot be read", async () => {
        // break the compressed data, which starts after the 30 byte header and the name
        const file = await pack({ "Mock.show": show("one") }, (zip) => zip.fill(0xff, 30 + "Mock.show".length, 30 + "Mock.show".length + 8))
        const folder = kept()
        await keepSongPack(file, folder)
        const close = vi.spyOn((yauzl as any).ZipFile.prototype, "close")
        expect((await readPackSong(folder, path.basename(file), "Mock.show")).error).toBeTruthy()
        expect(close).toHaveBeenCalled()
        close.mockRestore()
    })

    it("rejects a file that is not a zip", async () => {
        const file = path.join(dir, "text.mwpack")
        fs.writeFileSync(file, "not a zip")
        expect((await keepSongPack(file, kept())).error).toBeTruthy()
    })
})

describe("queueSongPacks", () => {
    it("keeps only .mwpack launch arguments, resolved from the caller's folder", () => {
        expect(queueSongPacks(["--no-sandbox", ".", "Sunday.MWPACK", "-p=x.mwpack"], dir)).toBe(1)
        expect(nextSongPack()).toBe(path.join(dir, "Sunday.MWPACK"))
        expect(nextSongPack()).toBeUndefined()
    })
})
