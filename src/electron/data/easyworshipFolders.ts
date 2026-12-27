import fs from "fs"
import path from "path"

// EasyWorship (6 and 7) keeps its song databases in
// <Documents>\Softouch\EasyWorship\<profile>\<version>\Databases\Data, usually profile "Default" and version "v6.1".
export interface EwFolder {
    dir: string
    words: string // SongWords.db
    songs: string | null // Songs.db
}

function listDirs(dir: string): string[] {
    try {
        return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name)
    } catch {
        return [] // missing or no access
    }
}

// file name match ignoring case ("SongWords.db", "SongsWords.db")
function findFile(dir: string, names: string[]): string | null {
    try {
        const found = fs.readdirSync(dir).find((f) => names.includes(f.toLowerCase()))
        return found ? path.join(dir, found) : null
    } catch {
        return null
    }
}

// a Databases\Data folder given by hand
export function findEasyWorshipFolder(dir: string): EwFolder | null {
    const words = findFile(dir, ["songwords.db", "songswords.db"])
    return words ? { dir, words, songs: findFile(dir, ["songs.db"]) } : null
}

// bounded-depth search from a user-chosen folder (Data, Databases, EasyWorship, Softouch, USB copy, etc.)
export function findEasyWorshipUnder(root: string, maxDepth = 7, maxDirs = 5000): EwFolder[] {
    if (!root) return []
    const result: EwFolder[] = []
    const queue: { dir: string; depth: number }[] = [{ dir: root, depth: 0 }]
    let visited = 0

    while (queue.length && visited < maxDirs) {
        const { dir, depth } = queue.shift()!
        visited++

        const hit = findEasyWorshipFolder(dir)
        if (hit) {
            result.push(hit)
            continue
        }

        if (depth >= maxDepth) continue
        for (const name of listDirs(dir)) {
            if (name.startsWith(".") || name === "node_modules") continue
            queue.push({ dir: path.join(dir, name), depth: depth + 1 })
        }
    }

    return result
}

// roots: folders that may hold "Softouch" (Documents, OneDrive Documents, Public Documents, ProgramData)
export function findEasyWorshipFolders(roots: string[]): EwFolder[] {
    const result: EwFolder[] = []
    for (const root of new Set(roots.filter(Boolean))) {
        const softouch = path.join(root, "Softouch")
        for (const product of listDirs(softouch).filter((n) => /^easyworship/i.test(n))) {
            for (const profile of listDirs(path.join(softouch, product))) {
                for (const version of listDirs(path.join(softouch, product, profile)).filter((n) => /^v\d/i.test(n))) {
                    const dir = path.join(softouch, product, profile, version, "Databases", "Data")
                    const words = findFile(dir, ["songwords.db", "songswords.db"])
                    if (words) result.push({ dir, words, songs: findFile(dir, ["songs.db"]) })
                }
            }
        }
    }
    return result
}

export function easyWorshipRoots(env: NodeJS.ProcessEnv, documents: string): string[] {
    const user = env.USERPROFILE || env.HOME || ""
    return [documents, user && path.join(user, "Documents"), user && path.join(user, "OneDrive", "Documents"), env.PUBLIC && path.join(env.PUBLIC, "Documents"), env.ProgramData || env.PROGRAMDATA || ""].filter(Boolean) as string[]
}
