import Database from "better-sqlite3"

// every table of a .db file as { table: rows[] }; the file is opened read-only
export function readSqliteTables(filePath: string): { [table: string]: any[] } {
    const db = new Database(filePath, { readonly: true })
    try {
        const tables: { [key: string]: any[] } = {}
        const tableNames = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]
        for (const { name } of tableNames) tables[name] = db.prepare(`SELECT * FROM \`${name}\``).all()
        return tables
    } finally {
        db.close()
    }
}
