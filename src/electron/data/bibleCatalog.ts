// Online Bible catalog: static files (index.json + one gzipped Bible per translation).
// A downloaded Bible is stored like an imported one, so it works offline.

import { createHash } from "crypto"
import fs from "fs"
import path from "path"
import { gunzipSync } from "zlib"
import { type CatalogBible, DEFAULT_BIBLES_URL } from "../../types/BibleCatalog"
import { getDataFolderPath, loadFile } from "../utils/files"

const STALL_MS = 20 * 1000
const MAX_FILE_BYTES = 20 * 1024 * 1024
const MAX_BIBLE_BYTES = 100 * 1024 * 1024

const OFFLINE = "Could not reach the Bible catalog. Check the internet connection, then retry."
const DAMAGED = "The download was damaged and has been discarded. Please retry."

class CatalogError extends Error {}

function catalogUrl(url: string | undefined, file: string) {
    const base = (url || DEFAULT_BIBLES_URL).trim().replace(/\/*$/, "/")
    try {
        if (/^https?:\/\//i.test(base)) return new URL(file, base).href
    } catch {}
    throw new CatalogError("The Bible catalog address is not valid. Check Settings > Connection.")
}

// the index decides file names on disk, so only accept plain values
function isCatalogBible(a: any): a is CatalogBible {
    if (!["id", "name", "file", "sha256", "abbreviation", "language", "license", "copyright"].every((key) => typeof a?.[key] === "string")) return false
    return /^[\w-]{1,40}$/.test(a.id) && /^[\p{L}\p{N}][\p{L}\p{N} ().,'-]{0,98}[\p{L}\p{N})]$/u.test(a.name) && /^[\w-]+\.json(\.gz)?$/.test(a.file) && /^[0-9a-f]{64}$/.test(a.sha256) && Number.isInteger(a.size) && a.size > 0 && a.size <= MAX_FILE_BYTES && Number.isInteger(a.year)
}

export function parseCatalog(content: string): CatalogBible[] {
    let bibles: any
    try {
        bibles = JSON.parse(content)?.bibles
    } catch {}
    if (!Array.isArray(bibles)) throw new CatalogError("This address has no Bible catalog. Check Settings > Connection.")
    return bibles.filter(isCatalogBible)
}

async function download(url: string, maxBytes: number, onProgress?: (bytes: number) => void) {
    const controller = new AbortController()
    let timeout = setTimeout(() => controller.abort(), STALL_MS)
    try {
        const res = await fetch(url, { signal: controller.signal })
        if (!res.ok || !res.body) throw new CatalogError(`The Bible catalog did not answer correctly (${res.status}). Please retry later.`)

        const chunks: Uint8Array[] = []
        let bytes = 0
        for await (const chunk of res.body as any as AsyncIterable<Uint8Array>) {
            clearTimeout(timeout)
            timeout = setTimeout(() => controller.abort(), STALL_MS)
            bytes += chunk.length
            if (bytes > maxBytes) throw new CatalogError(DAMAGED)
            chunks.push(chunk)
            onProgress?.(bytes)
        }
        return Buffer.concat(chunks)
    } catch (err) {
        controller.abort()
        throw err instanceof CatalogError ? err : new CatalogError(OFFLINE)
    } finally {
        clearTimeout(timeout)
    }
}

function getMessage(err: unknown) {
    if (err instanceof CatalogError) return err.message
    console.error("Bible catalog:", err)
    return "Could not save the Bible. Check the free disk space, then retry."
}

export async function getBibleCatalog(url?: string): Promise<{ bibles?: CatalogBible[]; error?: string }> {
    try {
        return { bibles: parseCatalog((await download(catalogUrl(url, "index.json"), 1024 * 1024)).toString("utf8")) }
    } catch (err) {
        return { error: getMessage(err) }
    }
}

// stored like an imported Bible; never overwrites another Bible that happens to have the same name
async function saveBible(bible: CatalogBible, content: any) {
    const folder = getDataFolderPath("scriptures")
    const getPath = (name: string) => path.join(folder, `${name}.fsb`)
    const isTaken = (name: string) => fs.existsSync(getPath(name)) && loadFile(getPath(name)).content?.[0] !== bible.id
    let name = bible.name
    for (let i = 2; isTaken(name); i++) name = `${bible.name} (${i})`

    // a crash or full disk must not leave half a Bible behind
    const tempPath = `${getPath(name)}.tmp`
    try {
        await fs.promises.writeFile(tempPath, JSON.stringify([bible.id, { ...content, name }]))
        await fs.promises.rename(tempPath, getPath(name))
    } finally {
        await fs.promises.rm(tempPath, { force: true })
    }
    return name
}

export async function downloadBible(bible: CatalogBible, url?: string, onProgress?: (bytes: number) => void): Promise<{ name?: string; error?: string }> {
    try {
        if (!isCatalogBible(bible)) throw new CatalogError(DAMAGED)

        const data = await download(catalogUrl(url, bible.file), bible.size, onProgress)
        if (createHash("sha256").update(data).digest("hex") !== bible.sha256) throw new CatalogError(DAMAGED)

        const content = JSON.parse((bible.file.endsWith(".gz") ? gunzipSync(data, { maxOutputLength: MAX_BIBLE_BYTES }) : data).toString("utf8"))
        if (!content?.books?.[0]?.chapters?.[0]?.verses?.[0]?.text) throw new CatalogError(DAMAGED)

        return { name: await saveBible(bible, content) }
    } catch (err) {
        return { error: getMessage(err) }
    }
}

// Offline Bibles shipped inside the app (KJV, Ang Dating Biblia 1905). Installed only when the user has no local Bible yet,
// and a Bible file that is already there is left alone. Needs no network.
export async function installBundledBibles(dir: string): Promise<{ bibles: { id: string; name: string; copyright: string }[]; error?: string }> {
    const result: { id: string; name: string; copyright: string }[] = []
    try {
        const folder = getDataFolderPath("scriptures")
        const have = fs.readdirSync(folder).some((a) => a.toLowerCase().endsWith(".fsb"))
        for (const bible of parseCatalog(fs.readFileSync(path.join(dir, "index.json"), "utf8"))) {
            const data = fs.readFileSync(path.join(dir, bible.file))
            if (createHash("sha256").update(data).digest("hex") !== bible.sha256) continue
            const known = fs.existsSync(path.join(folder, `${bible.name}.fsb`))
            if (!known && have) continue // the user already has Bibles of their own: only the first start gets the defaults
            if (!known) await saveBible(bible, JSON.parse(gunzipSync(data, { maxOutputLength: MAX_BIBLE_BYTES }).toString("utf8")))
            result.push({ id: bible.id, name: bible.name, copyright: bible.copyright })
        }
        return { bibles: result }
    } catch (err) {
        console.error("Bundled Bibles:", err)
        return { bibles: result, error: "Could not install the Bibles that come with the app." }
    }
}
