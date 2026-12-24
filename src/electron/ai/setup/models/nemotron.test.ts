import fs from "fs"
import os from "os"
import path from "path"
import { beforeEach, describe, expect, it, vi } from "vitest"

// stand-ins: a "model file" is its own checksum on the first line, then padding
let offline = false
vi.mock("../../../IPC/main", () => ({ sendToMain: vi.fn() }))
vi.mock("../sherpa-onnx", () => ({ ensureSherpaRuntime: vi.fn(async () => {}), isSherpaPlatformSupported: () => true, isSherpaRuntimeReady: () => true }))
vi.mock("../DownloadManager", () => ({
    DownloadManager: class {
        computeSha256 = async (f: string) => fs.readFileSync(f, "utf8").split("\n")[0]
        downloadFile = async (url: string, target: string) => {
            if (offline) throw new Error("network down")
            write(target, sums[url.split("/").pop()!])
        }
        safeUnlink = (f: string) => fs.rmSync(f, { force: true })
        isAbortError = () => false
        errorMessage = (e: Error) => e.message
        reportError = (error: string) => ({ ok: false, error })
        reportComplete = () => ({ ok: true })
    }
}))

import { NEMOTRON_MODEL_FILES, NemotronSetupManager } from "./nemotron"

const write = (file: string, sum: string) => fs.writeFileSync(file, sum + "\n" + "x".repeat(2000))
const VAD = "9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6"
const sums: Record<string, string> = { "silero_vad.onnx": VAD, ...Object.fromEntries(Object.values(NEMOTRON_MODEL_FILES).map((a) => [a.file, a.sha256])) }
const OLD_ENCODER = "2fff2166acaa535bd969fb223c1f0783d71029f143cb298bc54c2afe85abf772"

let dir = ""
const encoder = () => fs.readFileSync(path.join(dir, "encoder.int8.onnx"), "utf8").split("\n")[0]
beforeEach(() => {
    offline = false
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "nemo-"))
    for (const [file, sum] of Object.entries(sums)) write(path.join(dir, file), file === "encoder.int8.onnx" ? OLD_ENCODER : sum)
})

describe("upgrade from the 0.6.6 speech model", () => {
    it("the old model stays usable", async () => {
        expect(await NemotronSetupManager.checkIntegrity(dir)).toBe("previous")
    })
    it("a failed download leaves the old model in place", async () => {
        offline = true
        expect((await NemotronSetupManager.downloadEngine(dir)).ok).toBe(false)
        expect(encoder()).toBe(OLD_ENCODER)
        expect(await NemotronSetupManager.checkIntegrity(dir)).toBe("previous")
    })
    it("a good download replaces it", async () => {
        expect((await NemotronSetupManager.downloadEngine(dir)).ok).toBe(true)
        expect(encoder()).toBe(NEMOTRON_MODEL_FILES.encoder.sha256)
        expect(await NemotronSetupManager.checkIntegrity(dir)).toBe("ok")
        expect(fs.readdirSync(dir).filter((f) => f.endsWith(".new"))).toEqual([])
    })
})
