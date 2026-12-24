import { createHash } from "crypto"
import fs from "fs"
import http from "http"
import type { AddressInfo } from "net"
import JsonBible from "json-bible"
import path from "path"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { gzipSync } from "zlib"
import type { CatalogBible } from "../../types/BibleCatalog"
import { downloadBible, getBibleCatalog, parseCatalog } from "./bibleCatalog"

const h = vi.hoisted(() => {
    const fs = require("fs")
    return { folder: fs.mkdtempSync(require("path").join(require("os").tmpdir(), "my-worship-bibles-")) }
})
vi.mock("../utils/files", () => ({
    getDataFolderPath: () => h.folder,
    loadFile: (filePath: string) => ({ content: JSON.parse(require("fs").readFileSync(filePath, "utf8")) })
}))

const content = { name: "Test Bible", metadata: {}, books: [{ number: 43, name: "John", chapters: [{ number: 11, verses: [{ number: 35, text: "Jesus wept." }] }] }] }
const data = gzipSync(JSON.stringify(content))
const bible: CatalogBible = {
    id: "test",
    name: "Test Bible",
    abbreviation: "TB",
    language: "English",
    year: 1900,
    license: "Public domain",
    copyright: "Public domain",
    size: data.length,
    sha256: createHash("sha256").update(data).digest("hex"),
    file: "test.json.gz"
}

let server: http.Server
let url = ""
beforeAll(async () => {
    const files: { [path: string]: string | Buffer } = {
        "/bibles/index.json": JSON.stringify({ version: 1, bibles: [bible] }),
        "/bibles/test.json.gz": data,
        "/page/index.json": "<html></html>"
    }
    server = http.createServer((req, res) => {
        const file = files[req.url!]
        if (!file) res.statusCode = 404
        res.end(file)
    })
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/bibles`
})
beforeEach(() => fs.readdirSync(h.folder).forEach((name) => fs.rmSync(path.join(h.folder, name))))
afterAll(() => {
    server.close()
    fs.rmSync(h.folder, { recursive: true })
})

describe("parseCatalog", () => {
    it("reads the index", () => {
        expect(parseCatalog(JSON.stringify({ bibles: [bible] }))).toEqual([bible])
    })

    it("skips entries that could write or read outside the folders", () => {
        const invalid = [{ name: "../../evil" }, { name: "a/b" }, { file: "../secret.json" }, { file: "https://example.com/a.json" }, { id: "a/b" }, { id: undefined }, { sha256: "" }, { size: 1e12 }, { license: undefined }]
        expect(parseCatalog(JSON.stringify({ bibles: [null, ...invalid.map((a) => ({ ...bible, ...a })), bible] }))).toEqual([bible])
    })
})

describe("getBibleCatalog", () => {
    it("works with or without a slash at the end of the address", async () => {
        expect(await getBibleCatalog(url)).toEqual({ bibles: [bible] })
        expect(await getBibleCatalog(`${url}/`)).toEqual({ bibles: [bible] })
    })

    it("explains what went wrong", async () => {
        expect((await getBibleCatalog("http://127.0.0.1:1/")).error).toContain("internet connection")
        expect((await getBibleCatalog(url.replace("bibles", "page"))).error).toContain("no Bible catalog")
        expect((await getBibleCatalog(url.replace("bibles", "missing"))).error).toContain("404")
        expect((await getBibleCatalog("file:///etc")).error).toContain("not valid")
    })
})

describe("downloadBible", () => {
    it("stores a Bible the existing loader can open", async () => {
        const progress = vi.fn()
        expect(await downloadBible(bible, url, progress)).toEqual({ name: "Test Bible" })
        expect(progress).toHaveBeenLastCalledWith(bible.size)
        expect(fs.readdirSync(h.folder)).toEqual(["Test Bible.fsb"])

        const [id, stored] = JSON.parse(fs.readFileSync(path.join(h.folder, "Test Bible.fsb"), "utf8"))
        expect(id).toBe("test")
        const loaded = await JsonBible(stored)
        const chapter = await (await loaded.getBook(43)).getChapter(11)
        expect(chapter.getVerse(35).data.text).toBe("Jesus wept.")
    })

    it("rejects a file with another checksum or size and stores nothing", async () => {
        expect((await downloadBible({ ...bible, sha256: "0".repeat(64) }, url)).error).toContain("damaged")
        expect((await downloadBible({ ...bible, size: bible.size - 1 }, url)).error).toContain("damaged")
        expect(fs.readdirSync(h.folder)).toEqual([])
    })

    it("reports a lost connection and stores nothing", async () => {
        expect((await downloadBible(bible, "http://127.0.0.1:1/")).error).toContain("internet connection")
        expect(fs.readdirSync(h.folder)).toEqual([])
    })

    it("replaces its own file, but never another Bible with the same name", async () => {
        const other = path.join(h.folder, "Test Bible.fsb")
        fs.writeFileSync(other, JSON.stringify(["imported", content]))
        expect(await downloadBible(bible, url)).toEqual({ name: "Test Bible (2)" })
        expect(await downloadBible(bible, url)).toEqual({ name: "Test Bible (2)" })
        expect(JSON.parse(fs.readFileSync(other, "utf8"))[0]).toBe("imported")
        expect(fs.readdirSync(h.folder)).toHaveLength(2)
    })
})
