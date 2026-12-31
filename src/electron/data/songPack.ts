// A song pack (.mwpack) is a zip of .show files. It is read in memory, nothing is extracted to disk.
import fs from "fs"
import path from "path"
import yauzl from "yauzl"
import type { OnlineSongEntry, OnlineSongPreview } from "../../types/OnlineSong"
import { MAX_SHOW_BYTES, sanitizeSongFileName, validateAndSanitizeShow } from "./onlineSongs"

export const MAX_PACK_BYTES = 50 * 1024 * 1024
export const MAX_PACK_ENTRIES = 2000
const MAX_UNPACKED_BYTES = 100 * 1024 * 1024

export const isSongPack = (file: string) => /\.mwpack$/i.test(file)

// packs opened from the file manager wait here until the window asks for them
const pending: string[] = []
export function queueSongPacks(args: string[], cwd = process.cwd()): number {
    const files = args.filter((a) => !a.startsWith("-") && isSongPack(a)).map((a) => path.resolve(cwd, a))
    pending.push(...files)
    return files.length
}
export const nextSongPack = () => pending.shift()

// Opened packs are copied into one folder, so their titles are still listed after a restart
// and after the original file is moved. Songs are read one at a time, when the user adds one.
// shortcut: a pack with the same file name replaces the older copy, keep a list of copies if churches use one name for different packs
export async function keepSongPack(file: string, folder: string): Promise<{ error?: string }> {
    try {
        const stat = await fs.promises.stat(file)
        if (stat.size > MAX_PACK_BYTES) return { error: "Song pack is too large." }
        const { error } = await openPack(file)
        if (error) return { error }
        await fs.promises.mkdir(folder, { recursive: true })
        await fs.promises.copyFile(file, path.join(folder, path.basename(file)))
        return {}
    } catch (err) {
        console.error("Could not read song pack:", err)
        return { error: "Could not open this song pack." }
    }
}

/** Titles of all kept packs, from the file names inside them. No song is opened. */
export async function listSongPacks(folder: string): Promise<OnlineSongEntry[]> {
    const packs = (await fs.promises.readdir(folder).catch(() => [] as string[])).filter(isSongPack)
    const songs: OnlineSongEntry[] = []
    for (const pack of packs) {
        try {
            for (const { entry, name } of (await openPack(path.join(folder, pack))).songs || []) {
                songs.push({ id: `pack:${pack}/${entry}`, name, fileName: `${name}.show`, pack, entry })
            }
        } catch (err) {
            console.error("Could not read song pack:", pack, err)
        }
    }
    return songs.sort((a, b) => a.name.localeCompare(b.name))
}

type PackSong = { id?: string; show?: Record<string, any>; preview?: OnlineSongPreview; error?: string }

/** Reads only the wanted songs, in one pass over the pack. */
export async function readPackSongs(folder: string, pack: string, entries: string[]): Promise<Record<string, PackSong>> {
    const songs: Record<string, PackSong> = {}
    try {
        // basename: only the kept packs can be read
        const { read = [] } = await openPack(path.join(folder, path.basename(pack)), new Set(entries))
        for (const { entry, name, raw } of read) {
            // named after the file, the same as songs from the online folder
            const song = validateAndSanitizeShow(raw, name)
            songs[entry] = song.ok ? { id: song.id, show: { ...song.show, name }, preview: song.preview } : { error: song.error }
        }
    } catch (err) {
        console.error("Could not read song pack:", err)
    }
    return songs
}

export async function readPackSong(folder: string, pack: string, entry: string): Promise<PackSong> {
    return (await readPackSongs(folder, pack, [entry]))[entry] || { error: "Could not read this song from the song pack." }
}

type PackContent = { songs?: { entry: string; name: string }[]; read?: { entry: string; name: string; raw: string }[]; error?: string }

// lists the song entries, or reads the wanted ones
function openPack(file: string, wanted?: Set<string>): Promise<PackContent> {
    return new Promise((resolve, reject) => {
        // decoded names: yauzl rejects the whole archive on "../" and absolute paths
        yauzl.open(file, { lazyEntries: true }, (err, zip) => {
            if (err || !zip) return reject(err || new Error("Not a zip file"))

            const songs: NonNullable<PackContent["songs"]> = []
            const read: NonNullable<PackContent["read"]> = []
            let unpacked = 0
            // yauzl closes by itself only after the last entry
            const fail = (error: unknown) => {
                zip.close()
                reject(error)
            }
            const stop = (result: PackContent) => {
                zip.close()
                resolve(result)
            }

            if (zip.entryCount > MAX_PACK_ENTRIES) return stop({ error: "Song pack has too many files." })

            zip.on("error", fail)
            zip.on("end", () => resolve({ songs, read }))
            zip.on("entry", (entry: yauzl.Entry) => {
                const fileName = entry.fileName
                // folders and macOS metadata are not songs
                if (fileName.endsWith("/") || fileName.startsWith("__MACOSX/") || path.posix.basename(fileName).startsWith(".")) return zip.readEntry()

                const name = sanitizeSongFileName(path.posix.basename(fileName))
                if (!/\.show$/i.test(fileName) || !name || entry.uncompressedSize > MAX_SHOW_BYTES) return zip.readEntry()
                unpacked += entry.uncompressedSize
                if (unpacked > MAX_UNPACKED_BYTES) return stop({ error: "Song pack is too large." })

                if (!wanted) songs.push({ entry: fileName, name })
                if (!wanted?.has(fileName)) return zip.readEntry()

                zip.openReadStream(entry, (streamError, stream) => {
                    if (streamError || !stream) return fail(streamError)
                    const chunks: Buffer[] = []
                    stream.on("error", fail)
                    stream.on("data", (chunk: Buffer) => chunks.push(chunk))
                    stream.on("end", () => {
                        read.push({ entry: fileName, name, raw: Buffer.concat(chunks).toString("utf8") })
                        if (read.length === wanted.size) return stop({ read })
                        zip.readEntry()
                    })
                })
            })
            zip.readEntry()
        })
    })
}
