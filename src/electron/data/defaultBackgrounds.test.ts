import { createHash } from "crypto"
import fs from "fs"
import os from "os"
import path from "path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import manifest from "../../../public/backgrounds/manifest.json"
import { downloadBackground, listBackgrounds, removeBackground, type DefaultBackground } from "./defaultBackgrounds"

const data = Buffer.from("not really a video")
const item: DefaultBackground = { id: "bg-001", name: "Clouds", drive: "abc_123", size: data.length, md5: createHash("md5").update(data).digest("hex"), author: "Someone", source: "https://youtu.be/x", license: "CC BY" }
const answer = (body: Buffer | string, type = "video/mp4", status = 200) => vi.fn(async () => new Response(body as any, { status, headers: { "content-type": type } }))

let folder = ""
beforeEach(() => (folder = fs.mkdtempSync(path.join(os.tmpdir(), "bg-"))))
afterEach(() => {
    vi.unstubAllGlobals()
    fs.rmSync(folder, { recursive: true, force: true })
})

describe("default backgrounds", () => {
    it("ships 350 CC BY backgrounds, each with a thumbnail, checksum, unique drive/source, and credit", () => {
        expect(manifest.length).toBe(350)
        expect(new Set(manifest.map((a) => a.drive)).size).toBe(350)
        expect(new Set(manifest.map((a) => a.source)).size).toBe(350)
        expect(new Set(manifest.map((a) => a.name)).size).toBe(350)
        // these have text burned into the video (disclaimer, "Stay warm", subscribe banner)
        expect(manifest.filter((a) => ["bg-023", "bg-060", "bg-107"].includes(a.id))).toEqual([])
        for (const a of manifest) {
            expect(a.id).toMatch(/^bg-\d{3}$/)
            expect(a.md5).toMatch(/^[0-9a-f]{32}$/)
            expect(a.license).toBe("CC BY")
            expect([a.author, a.source, a.license].every(Boolean)).toBe(true)
            expect(fs.existsSync(path.join(__dirname, "../../../public/backgrounds", `${a.id}.jpg`))).toBe(true)
        }
    })

    it("downloads by public link, past the large file page, and verifies it", async () => {
        const fetcher = answer(data)
        vi.stubGlobal("fetch", fetcher)
        const seen: number[] = []
        const result = await downloadBackground(item, folder, (bytes) => seen.push(bytes))
        expect(result.path).toBe(path.join(folder, "bg-001.mp4"))
        expect(fs.readFileSync(result.path!)).toEqual(data)
        expect(seen.at(-1)).toBe(data.length)
        const url = String((fetcher.mock.calls[0] as any)[0])
        expect(url).toContain("id=abc_123")
        expect(url).toContain("confirm=t")
        expect(listBackgrounds([item], folder)[0].path).toBe(result.path)
    })

    it("leaves nothing behind when the download is wrong, refused or offline", async () => {
        const cases: [any, RegExp][] = [
            [answer(Buffer.from("x".repeat(data.length))), /damaged/],
            [answer(Buffer.concat([data, data])), /damaged/],
            [answer("<html>Quota exceeded</html>", "text/html; charset=utf-8"), /Google Drive/],
            [answer("no", "text/plain", 404), /404/],
            [vi.fn(async () => Promise.reject(new TypeError("fetch failed"))), /internet/]
        ]
        for (const [fetcher, message] of cases) {
            vi.stubGlobal("fetch", fetcher)
            expect((await downloadBackground(item, folder)).error).toMatch(message)
            expect(fs.readdirSync(folder)).toEqual([])
        }
        expect(listBackgrounds([item], folder)[0].path).toBeUndefined()
    })

    it("runs one download when clicked twice", async () => {
        const fetcher = answer(data)
        vi.stubGlobal("fetch", fetcher)
        const [a, b] = await Promise.all([downloadBackground(item, folder), downloadBackground(item, folder)])
        expect(a).toEqual(b)
        expect(fetcher).toHaveBeenCalledTimes(1)
    })

    it("does not download what is already there", async () => {
        fs.writeFileSync(path.join(folder, "bg-001.mp4"), data)
        const fetcher = answer(data)
        vi.stubGlobal("fetch", fetcher)
        expect((await downloadBackground(item, folder)).path).toBeDefined()
        expect(fetcher).not.toHaveBeenCalled()
    })

    it("removes only the downloaded file of that background", async () => {
        const target = path.join(folder, "bg-001.mp4")
        fs.writeFileSync(path.join(folder, "mine.mp4"), data)
        fs.writeFileSync(target, "a file of another size")
        expect((await removeBackground(item, folder)).error).toBeDefined()
        expect(fs.existsSync(target)).toBe(true)

        fs.writeFileSync(target, data)
        expect(await removeBackground(item, folder)).toEqual({})
        expect(fs.readdirSync(folder)).toEqual(["mine.mp4"])
    })

    it("follows redirects only to Google over https", async () => {
        const to = (location: string) => new Response(null, { status: 302, headers: { location } })
        const good = vi
            .fn()
            .mockResolvedValueOnce(to("https://doc-0.googleusercontent.com/x"))
            .mockResolvedValueOnce(new Response(data as any))
        vi.stubGlobal("fetch", good)
        expect((await downloadBackground(item, folder)).path).toBeDefined()
        expect(good.mock.calls[0][1].redirect).toBe("manual")
        fs.rmSync(path.join(folder, "bg-001.mp4"))

        for (const location of ["http://drive.google.com/x", "https://192.168.1.1/x", "https://google.com.evil.test/x", "https://evilgoogle.com/x"]) {
            const bad = vi.fn(async () => to(location))
            vi.stubGlobal("fetch", bad)
            expect((await downloadBackground(item, folder)).error, location).toMatch(/Google Drive/)
            expect(bad).toHaveBeenCalledTimes(1)
        }
        const loop = vi.fn(async () => to("https://drive.google.com/again"))
        vi.stubGlobal("fetch", loop)
        expect((await downloadBackground(item, folder)).error).toMatch(/Google Drive/)
        expect(loop.mock.calls.length).toBeLessThanOrEqual(6)
        expect(fs.readdirSync(folder)).toEqual([])
    })
})
