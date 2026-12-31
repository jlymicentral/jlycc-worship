import fs from "fs"
import os from "os"
import path from "path"
import { describe, expect, it } from "vitest"
import { runSplashChecks, type SplashCheck } from "./splashChecks"

describe("startup checklist", () => {
    it("reports what it really found, and keeps going when a check fails", async () => {
        const folder = fs.mkdtempSync(path.join(os.tmpdir(), "splash-"))
        fs.writeFileSync(path.join(folder, "a.show"), "")
        fs.writeFileSync(path.join(folder, "note.txt"), "")
        const seen: SplashCheck[] = []
        await runSplashChecks({ showsFolder: () => folder, bibleIndex: path.join(folder, "missing.json"), screens: () => 2, ndi: () => false }, (check) => seen.push(check))
        fs.rmSync(folder, { recursive: true, force: true })
        expect(seen).toEqual([
            { label: "1 show found", ok: true },
            { label: "Bibles: could not check", ok: false },
            { label: "2 screens connected", ok: true },
            { label: "NDI not available on this computer", ok: false }
        ])
    })
})
