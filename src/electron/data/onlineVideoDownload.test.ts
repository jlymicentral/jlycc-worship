import { createHash } from "crypto"
import fs from "fs"
import os from "os"
import path from "path"
import { describe, expect, it } from "vitest"
import { ensureYtDlp, runYtDlp, videoUrl, ytDlpArgs } from "./onlineVideoDownload"

const release = (binary: string, listed = binary) => {
    const calls: string[] = []
    const fetchFile = async (url: string) => {
        calls.push(url.split("/").pop()!)
        return Buffer.from(url.endsWith("SUMS") ? `${createHash("sha256").update(listed).digest("hex")}  tool\n` : binary)
    }
    return { calls, fetchFile }
}

describe("save online video", () => {
    it("only builds URLs from clean ids", () => {
        expect(videoUrl({ type: "youtube", id: "dQw4w9WgXcQ" })).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ")
        expect(videoUrl({ type: "vimeo", id: "123456" })).toBe("https://vimeo.com/123456")
        for (const id of ["--exec=rm", "dQw4w9WgXcQ&list=PL1", ""]) expect(videoUrl({ type: "youtube", id })).toBeNull()
    })

    it("installs yt-dlp only when the checksum matches, and once", async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mw-ytdlp-"))
        await expect(ensureYtDlp(dir, "tool", release("evil", "good").fetchFile)).rejects.toThrow("checksum")
        expect(fs.readdirSync(dir)).toEqual([])

        const ok = release("good")
        await ensureYtDlp(dir, "tool", ok.fetchFile)
        await ensureYtDlp(dir, "tool", ok.fetchFile)
        expect(ok.calls).toEqual(["SHA2-256SUMS", "tool", "SHA2-256SUMS"])
        fs.rmSync(dir, { recursive: true })
    })

    it("asks for one video, without cookies", () => {
        const args = ytDlpArgs("URL", "out.mp4", "ffmpeg", "node")
        expect(args).toContain("--no-playlist")
        expect(args).toContain("--ignore-config")
        expect(args.join(" ")).not.toMatch(/cookies/)
    })

    it("reports progress and the downloader's error", async () => {
        const seen: number[] = []
        await runYtDlp(process.execPath, ["-e", "console.log('PCT  42.4%')"], (p) => seen.push(p))
        expect(seen).toEqual([42])
        await expect(runYtDlp(process.execPath, ["-e", "console.error('ERROR: Sign in to confirm you are not a bot'); process.exit(1)"], () => {})).rejects.toThrow("still plays online")
    })
})
