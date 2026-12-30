// A song pack (.mwpack) is a zip of .show files. It is read in memory, nothing is extracted to disk.
import fs from "fs"
import path from "path"
import yauzl from "yauzl"
import type { SongPackResult } from "../../types/OnlineSong"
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

export async function readSongPack(file: string): Promise<SongPackResult> {
    try {
        const stat = await fs.promises.stat(file)
        if (stat.size > MAX_PACK_BYTES) return { error: "Song pack is too large." }
        return await readEntries(file)
    } catch (err) {
        console.error("Could not read song pack:", err)
        return { error: "Could not open this song pack." }
    }
}

function readEntries(file: string): Promise<SongPackResult> {
    return new Promise((resolve, reject) => {
        // decoded names: yauzl rejects the whole archive on "../" and absolute paths
        yauzl.open(file, { lazyEntries: true }, (err, zip) => {
            if (err || !zip) return reject(err || new Error("Not a zip file"))

            const songs: NonNullable<SongPackResult["songs"]> = []
            let invalid = 0
            let unpacked = 0
            const stop = (error: string) => {
                zip.close()
                resolve({ error })
            }

            if (zip.entryCount > MAX_PACK_ENTRIES) return stop("Song pack has too many files.")

            zip.on("error", reject)
            zip.on("end", () => resolve({ songs, invalid }))
            zip.on("entry", (entry: yauzl.Entry) => {
                const fileName = entry.fileName
                // folders and macOS metadata are not songs
                if (fileName.endsWith("/") || fileName.startsWith("__MACOSX/") || path.posix.basename(fileName).startsWith(".")) return zip.readEntry()

                const name = sanitizeSongFileName(path.posix.basename(fileName))
                if (!/\.show$/i.test(fileName) || !name || entry.uncompressedSize > MAX_SHOW_BYTES) {
                    invalid++
                    return zip.readEntry()
                }
                unpacked += entry.uncompressedSize
                if (unpacked > MAX_UNPACKED_BYTES) return stop("Song pack is too large.")

                zip.openReadStream(entry, (streamError, stream) => {
                    if (streamError || !stream) return reject(streamError)
                    const chunks: Buffer[] = []
                    stream.on("error", reject)
                    stream.on("data", (chunk: Buffer) => chunks.push(chunk))
                    stream.on("end", () => {
                        const song = validateAndSanitizeShow(Buffer.concat(chunks).toString("utf8"), name)
                        // named after the file, the same as songs from the online folder
                        if (song.ok) songs.push({ id: song.id, name, show: { ...song.show, name } })
                        else invalid++
                        zip.readEntry()
                    })
                })
            })
            zip.readEntry()
        })
    })
}
