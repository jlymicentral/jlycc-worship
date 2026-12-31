import { createHash } from "crypto"
import fs from "fs"
import path from "path"
import type { DefaultBackground } from "../../types/DefaultBackground"

// Videos kept in a public Drive folder, listed in public/backgrounds/manifest.json. No key or login.
export type { DefaultBackground }

const STALL_MS = 30000
const DAMAGED = "The download was damaged. Please retry."

export class DownloadError extends Error {}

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

/** Deletes the downloaded file of one listed background. A file of a different size is not ours. */
export async function removeBackground(item: DefaultBackground, folder: string): Promise<{ error?: string }> {
    if (!isInstalled(folder, item)) return { error: "This file is not the downloaded background, so it was kept." }
    try {
        await fs.promises.rm(filePath(folder, item))
        return {}
    } catch (err) {
        console.error("Default background:", err)
        return { error: "Could not remove the file. Stop anything that is playing it, then retry." }
    }
}

// "confirm=t" answers the "too large to scan for viruses" page Drive shows for big files
export const driveDownloadUrl = (id: string) => `https://drive.usercontent.google.com/download?id=${encodeURIComponent(id)}&export=download&confirm=t`
const link = driveDownloadUrl

// the download may bounce between Google servers; a hotel or captive Wi-Fi must not send us elsewhere
export const isGoogleHost = (url: URL) => url.protocol === "https:" && /(^|\.)(google|googleusercontent)\.com$/.test(url.hostname)
const MAX_HOPS = 5

export async function fetchFromGoogle(address: string, signal: AbortSignal) {
    let url = new URL(address)
    if (!isGoogleHost(url)) throw new DownloadError("Only Google Drive HTTPS links are allowed.")
    for (let hop = 0; hop <= MAX_HOPS; hop++) {
        const res = await fetch(url.href, { signal, redirect: "manual" })
        const location = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null
        if (!location) return res

        url = new URL(location, url)
        if (!isGoogleHost(url)) break
    }
    throw new DownloadError("Google Drive did not send the file: the network redirected the download. Please retry later.")
}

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
        const res = await fetchFromGoogle(link(item.drive), controller.signal).catch((err) => {
            if (err instanceof DownloadError) throw err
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
