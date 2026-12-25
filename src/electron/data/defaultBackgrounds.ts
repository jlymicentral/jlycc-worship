import { createHash } from "crypto"
import fs from "fs"
import path from "path"
import type { DefaultBackground } from "../../types/DefaultBackground"

// Videos kept in a public Drive folder, listed in public/backgrounds/manifest.json. No key or login.
export type { DefaultBackground }

const STALL_MS = 30000
const DAMAGED = "The download was damaged. Please retry."

class DownloadError extends Error {}

const filePath = (folder: string, item: DefaultBackground) => path.join(folder, `${item.id}.mp4`)

function isInstalled(folder: string, item: DefaultBackground) {
    try {
        return fs.statSync(filePath(folder, item)).size === item.size
    } catch {
        return false
    }
}

export function listBackgrounds(items: DefaultBackground[], folder: string) {
    return items.map((item) => (isInstalled(folder, item) ? { ...item, path: filePath(folder, item) } : { ...item, path: undefined }))
}

// "confirm=t" answers the "too large to scan for viruses" page Drive shows for big files
const link = (id: string) => `https://drive.usercontent.google.com/download?id=${encodeURIComponent(id)}&export=download&confirm=t`

// a second click while it runs waits for the same download instead of writing over it
const running = new Map<string, ReturnType<typeof fetchBackground>>()

export function downloadBackground(item: DefaultBackground, folder: string, onProgress?: (bytes: number) => void) {
    const target = filePath(folder, item)
    let job = running.get(target)
    if (!job) running.set(target, (job = fetchBackground(item, folder, onProgress).finally(() => running.delete(target))))
    return job
}

async function fetchBackground(item: DefaultBackground, folder: string, onProgress?: (bytes: number) => void): Promise<{ path?: string; error?: string }> {
    const target = filePath(folder, item)
    if (isInstalled(folder, item)) return { path: target }

    const temp = `${target}.part`
    const controller = new AbortController()
    let stall = setTimeout(() => controller.abort(), STALL_MS)
    let file: fs.promises.FileHandle | null = null
    try {
        const res = await fetch(link(item.drive), { signal: controller.signal }).catch(() => {
            throw new DownloadError("Could not reach Google Drive. Check the internet, then retry.")
        })
        if (!res.ok || !res.body) throw new DownloadError(`Google Drive did not send the file (${res.status}). Please retry later.`)
        // a web page instead of a video: daily limit, removed file or a Wi-Fi login page
        if (res.headers.get("content-type")?.includes("text/html")) throw new DownloadError("Google Drive is not giving out this file right now. Please retry later.")

        fs.mkdirSync(folder, { recursive: true })
        file = await fs.promises.open(temp, "w")
        const hash = createHash("md5")
        let bytes = 0
        for await (const chunk of res.body as any as AsyncIterable<Uint8Array>) {
            clearTimeout(stall)
            stall = setTimeout(() => controller.abort(), STALL_MS)
            bytes += chunk.length
            if (bytes > item.size) throw new DownloadError(DAMAGED)
            hash.update(chunk)
            await file.write(chunk)
            onProgress?.(bytes)
        }
        if (hash.digest("hex") !== item.md5) throw new DownloadError(DAMAGED)

        await file.close()
        file = null
        await fs.promises.rename(temp, target)
        return { path: target }
    } catch (err: any) {
        controller.abort()
        if (err instanceof DownloadError) return { error: err.message }
        console.error("Default background:", err)
        const disk = typeof err?.code === "string"
        return { error: disk ? "Could not save the file. Check the free disk space, then retry." : "The download stopped. Check the internet, then retry." }
    } finally {
        clearTimeout(stall)
        await file?.close()
        await fs.promises.rm(temp, { force: true })
    }
}
