import fs from "fs"
import os from "os"
import path from "path"
import { afterAll, describe, expect, it } from "vitest"
import { findSongFiles } from "./songFolder"

const root = fs.mkdtempSync(path.join(os.tmpdir(), "song-folder-"))
const put = (name: string) => {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true })
    fs.writeFileSync(path.join(root, name), "x")
}
afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

describe("findSongFiles", () => {
    it("groups songs from nested folders and skips other files, links and hidden files", () => {
        ;["a.txt", "sub/b.DOCX", "sub/c.pro6", "sub/deep/d.cho", "photo.jpg", ".hidden.txt", "1/2/3/4/5/6/too-deep.txt"].forEach(put)
        fs.symlinkSync(root, path.join(root, "loop"))

        const { groups, count } = findSongFiles(root)
        const names = Object.fromEntries(Object.entries(groups).map(([kind, files]) => [kind, files.map((f) => path.basename(f))]))
        expect(names).toEqual({ txt: ["a.txt"], word: ["b.DOCX"], propresenter: ["c.pro6"], chordpro: ["d.cho"] })
        expect(count).toBe(4)
    })
})
