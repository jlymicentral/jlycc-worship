import fs from "fs"
import path from "path"

const KINDS: { [extension: string]: string } = { txt: "txt", doc: "word", docx: "word", pro: "propresenter", pro4: "propresenter", pro5: "propresenter", pro6: "propresenter", cho: "chordpro", crd: "chordpro", chopro: "chordpro", chordpro: "chordpro" }
const MAX_DEPTH = 5
const MAX_FILES = 2000

/** The song files under a folder, grouped by the importer that reads them. Links are not followed. */
export function findSongFiles(folder: string) {
    const groups: { [kind: string]: string[] } = {}
    let count = 0

    const walk = (dir: string, depth: number) => {
        let entries: fs.Dirent[] = []
        try {
            entries = fs.readdirSync(dir, { withFileTypes: true })
        } catch (err) {
            console.warn("Could not read folder:", err)
        }

        for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
            if (count >= MAX_FILES || entry.name.startsWith(".")) continue
            const file = path.join(dir, entry.name)
            if (entry.isDirectory()) {
                if (depth < MAX_DEPTH) walk(file, depth + 1)
                continue
            }
            const kind = entry.isFile() ? KINDS[path.extname(entry.name).slice(1).toLowerCase()] : undefined
            if (!kind) continue
            ;(groups[kind] ||= []).push(file)
            count++
        }
    }
    walk(folder, 0)

    return { groups, count, full: count >= MAX_FILES }
}
