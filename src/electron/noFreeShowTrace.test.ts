import { execFileSync } from "child_process"
import fs from "fs"
import path from "path"
import { expect, it } from "vitest"

const ROOT = path.join(__dirname, "../..")
const ALLOWLIST = "scripts/freeshow-allowlist.txt"
// the name itself, and servers of the original project that do not contain it
const TRACE = /freeshow|churchapps\.github\.io|firebase(io|app|database|storage)|api\.churchapps\.org\/content/i
const THIS_FILE = "src/electron/noFreeShowTrace.test.ts"

it("has no trace of the original project's name outside the allowlist", () => {
    const allowed = fs
        .readFileSync(path.join(ROOT, ALLOWLIST), "utf8")
        .split("\n")
        .filter((line) => line.trim() && !line.startsWith("#"))
        // the text column can contain "|" itself, but never " | "
        .map((line) => line.split(" | ").map((part) => part.trim()))
    const used = new Set<string[]>()

    // tracked and new files, but not ignored build output
    const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "src", "public", "config", "mcp", "README.md"], { cwd: ROOT, encoding: "utf8" }).split("\0")
    const found: string[] = []
    for (const file of files) {
        if (!file || file === THIS_FILE || !fs.existsSync(path.join(ROOT, file))) continue
        if (TRACE.test(file)) found.push(file)

        const lines = fs.readFileSync(path.join(ROOT, file), "latin1").split("\n")
        lines.forEach((line, i) => {
            if (!TRACE.test(line)) return
            const entry = allowed.find(([allowedPath, text]) => allowedPath === file && line.includes(text))
            if (entry) used.add(entry)
            else found.push(`${file}:${i + 1}: ${line.trim().slice(0, 160)}`)
        })
    }

    expect(found).toEqual([])
    expect(allowed.filter((entry) => entry.length !== 3 || !used.has(entry))).toEqual([])
})
