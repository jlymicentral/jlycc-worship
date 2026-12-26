import fs from "fs"
import path from "path"
import { ToMain } from "../../types/IPC/ToMain"
import { sendToMain } from "../IPC/main"
import { readFile } from "../utils/files"
import { getBackups } from "./backup"
import { hasBrokenProjects, recoverProjects } from "./projectGuard"
import { _store, getStore, setStore } from "./store"
import { decompressZipStream } from "./zip"

async function readBackup(backupPath: string) {
    try {
        if (!backupPath.endsWith(".zip")) return JSON.parse(readFile(path.join(backupPath, "projects.json")) || "{}")
        const [file] = await decompressZipStream(backupPath, false, { shouldSkip: (entry) => entry.name !== "projects.json" })
        return JSON.parse(String(file?.content || "{}"))
    } catch (err) {
        console.warn("Could not read backup:", backupPath, err)
        return {}
    }
}

/** The services as saved, repaired from the backups if a list in them is damaged. The damaged file is kept. */
export async function loadProjects() {
    const current = getStore("PROJECTS")
    if (!hasBrokenProjects(current)) return current

    const file = _store.PROJECTS?.path
    if (file && fs.existsSync(file)) fs.copyFileSync(file, file.replace(/\.json$/, `.damaged-${Date.now()}.json`))

    const newestFirst = getBackups().sort((a, b) => b.date - a.date)
    const backups = []
    for (const backup of newestFirst.slice(0, 30)) backups.push(await readBackup(backup.path))

    const { data, restored, emptied } = recoverProjects(current, backups)
    setStore(_store.PROJECTS, data)

    const messages = []
    if (restored.length) messages.push(`Repaired from a backup: ${restored.join(", ")}. Please check the items.`)
    if (emptied.length) messages.push(`No backup found for: ${emptied.join(", ")}. Only the last added item is left.`)
    sendToMain(ToMain.ALERT, "A damaged service was found. " + messages.join(" "))

    return data
}
