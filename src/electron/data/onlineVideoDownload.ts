// Saves ONE online video for offline use, only when the operator asks. No cookies, no playlists, no bot-check bypass.
import { spawn } from "child_process"
import { createHash } from "crypto"
import fs from "fs/promises"
import path from "path"

// official yt-dlp release; every file is checked against the release's own SHA2-256SUMS
const RELEASE = "https://github.com/yt-dlp/yt-dlp/releases/latest/download"
const ASSETS: Record<string, string> = {
    "win32-x64": "yt-dlp.exe",
    "win32-arm64": "yt-dlp_arm64.exe",
    "darwin-x64": "yt-dlp_macos",
    "darwin-arm64": "yt-dlp_macos",
    "linux-x64": "yt-dlp_linux",
    "linux-arm64": "yt-dlp_linux_aarch64"
}

export type OnlineVideo = { type: "youtube" | "vimeo"; id: string }

export function videoUrl({ type, id }: OnlineVideo) {
    if (type === "youtube" && /^[A-Za-z0-9_-]{11}$/.test(id)) return `https://www.youtube.com/watch?v=${id}`
    if (type === "vimeo" && /^\d+$/.test(id)) return `https://vimeo.com/${id}`
    return null
}

const sha256 = (data: Uint8Array) => createHash("sha256").update(data).digest("hex")

async function get(url: string) {
    const response = await fetch(url, { signal: AbortSignal.timeout(10 * 60 * 1000) })
    if (!response.ok) throw new Error(`Download failed (${response.status}): ${url}`)
    return Buffer.from(await response.arrayBuffer())
}

/** The latest official yt-dlp in dir, fetched only when missing or outdated. Nothing unverified is ever written. */
export async function ensureYtDlp(dir: string, asset = ASSETS[`${process.platform}-${process.arch}`], fetchFile = get) {
    if (!asset) throw new Error(`No yt-dlp build for ${process.platform}/${process.arch}`)
    const sums = (await fetchFile(`${RELEASE}/SHA2-256SUMS`)).toString()
    const expected = sums
        .split("\n")
        .map((line) => line.trim().split(/\s+/))
        .find(([, name]) => name === asset)?.[0]
    if (!expected) throw new Error(`No checksum published for ${asset}`)

    const file = path.join(dir, asset)
    const installed = await fs.readFile(file).catch(() => null)
    if (installed && sha256(installed) === expected) return file

    const data = await fetchFile(`${RELEASE}/${asset}`)
    if (sha256(data) !== expected) throw new Error("yt-dlp checksum does not match, nothing was installed.")
    await fs.mkdir(dir, { recursive: true })
    const part = `${file}.${process.pid}-${Math.random().toString(36).slice(2)}.part`
    await fs.writeFile(part, data, { mode: 0o755 })
    await fs.rename(part, file)
    return file
}

export function ytDlpArgs(url: string, out: string, ffmpeg: string, node: string) {
    return [
        "--ignore-config", // a user config file must not add cookies or playlist options
        "--no-playlist",
        "--newline",
        "--progress",
        "--progress-template",
        "download:PCT %(progress._percent_str)s",
        "--js-runtimes",
        `node:${node}`,
        ...(path.isAbsolute(ffmpeg) ? ["--ffmpeg-location", ffmpeg] : []),
        "-f",
        "bv*[vcodec^=avc1][height<=1080]+ba[ext=m4a]/b[ext=mp4]",
        "--merge-output-format",
        "mp4",
        "-o",
        out,
        url
    ]
}

export function runYtDlp(bin: string, args: string[], onProgress: (percent: number) => void) {
    return new Promise<void>((resolve, reject) => {
        // Electron's own binary doubles as the Node runtime yt-dlp needs for YouTube
        const child = spawn(bin, args, { windowsHide: true, timeout: 30 * 60 * 1000, env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } })
        let errors = ""
        child.stdout.on("data", (chunk) => {
            const percent = [...String(chunk).matchAll(/PCT\s+([\d.]+)%/g)].pop()
            if (percent) onProgress(Math.round(Number(percent[1])))
        })
        child.stderr.on("data", (chunk) => (errors = (errors + chunk).slice(-4000)))
        child.on("error", reject)
        child.on("close", (code) => {
            if (code === 0) return resolve()
            const message = errors.split("\n").find((line) => line.startsWith("ERROR:"))
            // no bypass for the bot check, and do not pass on yt-dlp's advice to use cookies
            if (message?.includes("not a bot")) return reject(new Error("YouTube asked for a bot check on this network, so the video was not saved. It still plays online."))
            reject(new Error(message || `yt-dlp stopped (${code ?? "timed out"})`))
        })
    })
}
