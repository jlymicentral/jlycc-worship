import fs from "fs"
import os from "os"
import path from "path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

let root = ""
vi.mock("../utils/files", async () => {
    const fsm = await import("fs")
    const pathm = await import("path")
    return {
        getDataFolderPath: () => (fsm.mkdirSync(pathm.join(root, "scriptures"), { recursive: true }), pathm.join(root, "scriptures")),
        loadFile: (p: string) => ({ content: JSON.parse(fsm.readFileSync(p, "utf8")) })
    }
})

import { installBundledBibles } from "./bibleCatalog"

const bundled = path.resolve(__dirname, "../../../public/bibles")
const folder = () => path.join(root, "scriptures")
const files = () => fs.readdirSync(folder()).sort()

beforeEach(() => void (root = fs.mkdtempSync(path.join(os.tmpdir(), "bundled-"))))
afterEach(() => fs.rmSync(root, { recursive: true, force: true }))

describe("Bibles that ship with the app", () => {
    it("empty Bibles folder: KJV and Ang Dating Biblia 1905 are installed with real text", async () => {
        const res = await installBundledBibles(bundled)
        expect(res.error).toBeUndefined()
        expect(res.bibles.map((a) => a.id)).toEqual(["kjv", "adb1905"])
        expect(files()).toEqual(["Ang Dating Biblia 1905.fsb", "King James Version.fsb"])

        const [id, kjv] = JSON.parse(fs.readFileSync(path.join(folder(), "King James Version.fsb"), "utf8"))
        expect(id).toBe("kjv")
        const john = kjv.books.find((b: any) => /^john$/i.test(b.name))
        expect(john.chapters[2].verses.find((v: any) => Number(v.number) === 16).text).toMatch(/For God so loved the world/)

        const adb = JSON.parse(fs.readFileSync(path.join(folder(), "Ang Dating Biblia 1905.fsb"), "utf8"))[1]
        const juan = adb.books.find((b: any) => /^(juan|john)$/i.test(b.name))
        expect(juan.chapters[2].verses.find((v: any) => Number(v.number) === 16).text).toMatch(/Sapagka't gayon/i)
    })

    it("second start does not copy again", async () => {
        await installBundledBibles(bundled)
        const stamp = fs.statSync(path.join(folder(), "King James Version.fsb")).mtimeMs
        await new Promise((r) => setTimeout(r, 20))
        const res = await installBundledBibles(bundled)
        expect(res.bibles).toHaveLength(2)
        expect(fs.statSync(path.join(folder(), "King James Version.fsb")).mtimeMs).toBe(stamp)
        expect(files()).toHaveLength(2)
    })

    it("an edited Bible file is never overwritten", async () => {
        fs.mkdirSync(folder(), { recursive: true })
        fs.writeFileSync(path.join(folder(), "King James Version.fsb"), JSON.stringify(["kjv", { name: "mine", books: [] }]))
        await installBundledBibles(bundled)
        expect(JSON.parse(fs.readFileSync(path.join(folder(), "King James Version.fsb"), "utf8"))[1].name).toBe("mine")
    })

    it("a user who already has their own Bible gets nothing added", async () => {
        fs.mkdirSync(folder(), { recursive: true })
        fs.writeFileSync(path.join(folder(), "My Bible.fsb"), JSON.stringify(["mine", { name: "My Bible", books: [] }]))
        const res = await installBundledBibles(bundled)
        expect(res.bibles).toEqual([])
        expect(files()).toEqual(["My Bible.fsb"])
    })
})
