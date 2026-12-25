import Database from "better-sqlite3"
import fs from "fs"
import os from "os"
import path from "path"

// every table of a .db file as { table: rows[] }; read-only unless it is our own copy
export function readSqliteTables(filePath: string, readonly = true): { [table: string]: any[] } {
    const db = new Database(filePath, { readonly })
    try {
        const tables: { [key: string]: any[] } = {}
        const tableNames = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]
        for (const { name } of tableNames) tables[name] = db.prepare(`SELECT * FROM \`${name}\``).all()
        return tables
    } finally {
        db.close()
    }
}

// Reads a throwaway copy, for another program's database (EasyWorship may be running): the original is never opened
export function readSqliteCopy(filePath: string) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mw-db-"))
    const copy = path.join(dir, path.basename(filePath))
    try {
        fs.copyFileSync(filePath, copy)
        // unfinished writes live beside the database
        for (const suffix of ["-wal", "-journal"]) if (fs.existsSync(filePath + suffix)) fs.copyFileSync(filePath + suffix, copy + suffix)
        return readSqliteTables(copy, false)
    } finally {
        try {
            fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
        } catch {
            // antivirus may hold the copy for a moment: the read is still good
        }
    }
}
