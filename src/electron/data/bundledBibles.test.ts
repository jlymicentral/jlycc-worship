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

const ALL_SIX_FILES = [
    "American Standard Version.fsb",
    "Ang Dating Biblia 1905.fsb",
    "Berean Standard Bible.fsb",
    "King James Version.fsb",
    "Reina-Valera 1909.fsb",
    "World English Bible.fsb"
]

beforeEach(() => void (root = fs.mkdtempSync(path.join(os.tmpdir(), "bundled-"))))
afterEach(() => fs.rmSync(root, { recursive: true, force: true }))

describe("Bibles that ship with the app (6 public-domain offline Bibles)", () => {
    it("fresh install: all 6 public-domain Bibles (KJV, ADB1905, BSB, WEB, RV1909, ASV) are installed with real John 3:16 text", async () => {
        const res = await installBundledBibles(bundled)
        expect(res.error).toBeUndefined()
        expect(res.bibles.map((a) => a.id)).toEqual(["kjv", "adb1905", "bsb", "web", "rv1909", "asv"])
        expect(files()).toEqual(ALL_SIX_FILES)

        const checkJohn316 = (file: string, pattern: RegExp) => {
            const [, bible] = JSON.parse(fs.readFileSync(path.join(folder(), file), "utf8"))
            const john = bible.books.find((b: any) => /^(john|juan|san juan)$/i.test(b.name))
            expect(john.chapters[2].verses.find((v: any) => Number(v.number) === 16).text).toMatch(pattern)
        }
        checkJohn316("King James Version.fsb", /For God so loved the world/)
        checkJohn316("Ang Dating Biblia 1905.fsb", /Sapagka't gayon/i)
        checkJohn316("Berean Standard Bible.fsb", /For God so loved the world/)
        checkJohn316("World English Bible.fsb", /For God so loved the world/)
        checkJohn316("Reina-Valera 1909.fsb", /Porque de tal manera amó Dios/i)
        checkJohn316("American Standard Version.fsb", /For God so loved the world/)
    })

    it("second start does not copy again", async () => {
        await installBundledBibles(bundled)
        const stamp = fs.statSync(path.join(folder(), "King James Version.fsb")).mtimeMs
        await new Promise((r) => setTimeout(r, 20))
        const res = await installBundledBibles(bundled)
        expect(res.bibles).toHaveLength(6)
        expect(fs.statSync(path.join(folder(), "King James Version.fsb")).mtimeMs).toBe(stamp)
        expect(files()).toHaveLength(6)
    })

    it("an edited Bible file is never overwritten", async () => {
        fs.mkdirSync(folder(), { recursive: true })
        fs.writeFileSync(path.join(folder(), "King James Version.fsb"), JSON.stringify(["kjv", { name: "mine", books: [] }]))
        await installBundledBibles(bundled)
        expect(JSON.parse(fs.readFileSync(path.join(folder(), "King James Version.fsb"), "utf8"))[1].name).toBe("mine")
        expect(files()).toEqual(ALL_SIX_FILES)
    })

    it("upgrade from 0.9.11 (KJV + ADB1905 already present): installs BSB, WEB, RV1909, ASV without overwriting or duplicating", async () => {
        fs.mkdirSync(folder(), { recursive: true })
        fs.writeFileSync(path.join(folder(), "King James Version.fsb"), JSON.stringify(["kjv", { name: "King James Version", books: [{ name: "CustomKJV" }] }]))
        fs.writeFileSync(path.join(folder(), "Ang Dating Biblia 1905.fsb"), JSON.stringify(["adb1905", { name: "Ang Dating Biblia 1905", books: [] }]))

        const res = await installBundledBibles(bundled)
        expect(res.error).toBeUndefined()
        expect(files()).toEqual(ALL_SIX_FILES)
        expect(JSON.parse(fs.readFileSync(path.join(folder(), "King James Version.fsb"), "utf8"))[1].books[0].name).toBe("CustomKJV")
    })

    it("user who already imported BSB/WEB under custom filenames/IDs gets no duplicates", async () => {
        fs.mkdirSync(folder(), { recursive: true })
        fs.writeFileSync(path.join(folder(), "My Bible.fsb"), JSON.stringify(["mine", { name: "My Bible", books: [] }]))
        fs.writeFileSync(path.join(folder(), "BSB - Berean Standard Bible.fsb"), JSON.stringify(["custom-bsb", { name: "BSB - Berean Standard Bible", books: [] }]))
        fs.writeFileSync(path.join(folder(), "WEB.fsb"), JSON.stringify(["custom-web", { name: "World English Bible", books: [] }]))

        const res = await installBundledBibles(bundled)
        expect(res.error).toBeUndefined()
        // Only the 4 missing bundled Bibles (KJV, ADB1905, RV1909, ASV) are added; BSB & WEB are NOT duplicated
        expect(files()).toEqual([
            "American Standard Version.fsb",
            "Ang Dating Biblia 1905.fsb",
            "BSB - Berean Standard Bible.fsb",
            "King James Version.fsb",
            "My Bible.fsb",
            "Reina-Valera 1909.fsb",
            "WEB.fsb"
        ])
        expect(res.bibles.map((a) => a.id)).toEqual(["kjv", "adb1905", "rv1909", "asv"])
    })
})
