import fs from "fs"
import os from "os"
import path from "path"
import { afterAll, describe, expect, it } from "vitest"
import { shouldAskAiCli } from "../aiCliLogic"
import { AiCli, addArgs, findClaude } from "./aiCli"

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "aicli-"))
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }))

describe("findClaude", () => {
    const home = path.join(tmp, "home")
    const bin = path.join(home, ".local", "bin")
    fs.mkdirSync(bin, { recursive: true })

    it("finds nothing on a PC without it", () => {
        expect(findClaude({ env: { PATH: "" }, home: path.join(tmp, "empty"), platform: "win32" })).toBe("")
    })

    it("finds the default install folder, and the Windows exe before the npm shim", () => {
        fs.writeFileSync(path.join(bin, "claude.cmd"), "")
        fs.writeFileSync(path.join(bin, "claude.exe"), "")
        expect(findClaude({ env: { PATH: "" }, home, platform: "win32" })).toBe(path.join(bin, "claude.exe"))
    })
})

describe("shouldAskAiCli", () => {
    const base = { found: true, outputLive: false, popupOpen: false }

    it("asks once, only when idle and Claude Code is there", () => {
        expect(shouldAskAiCli(base)).toBe(true)
        expect(shouldAskAiCli({ ...base, found: false })).toBe(false)
        expect(shouldAskAiCli({ ...base, outputLive: true })).toBe(false)
        expect(shouldAskAiCli({ ...base, popupOpen: true })).toBe(false)
        for (const answer of ["connected", "declined", "disconnected"] as const) expect(shouldAskAiCli({ ...base, answer })).toBe(false)
    })
})

describe.skipIf(process.platform === "win32")("AiCli connect and disconnect", () => {
    // a stand-in CLI that records its arguments
    const log = path.join(tmp, "calls.txt")
    const cli = path.join(tmp, "claude")
    fs.writeFileSync(cli, `#!/bin/sh\necho "$@" >> "${log}"\n`, { mode: 0o755 })
    const server = { command: "/opt/My Worship/myworship", script: "/opt/My Worship/mcp.mjs", url: "http://127.0.0.1:5506", key: "abc123" }

    it("registers with the CLI's own command and remembers the answer", async () => {
        const ai = new AiCli(tmp, () => cli)
        expect(ai.status()).toEqual({ found: true, answer: undefined })
        expect(await ai.connect(server, true)).toBe(true)
        expect(ai.status().answer).toBe("connected")
        expect(fs.readFileSync(log, "utf8")).toContain(addArgs(server).join(" "))
        expect(await ai.disconnect()).toEqual({ ok: true, apiWasOff: true })
        expect(ai.status().answer).toBe("disconnected")
    })

    it("a failing CLI leaves it unconnected", async () => {
        const dir = fs.mkdtempSync(path.join(tmp, "f-"))
        const ai = new AiCli(dir, () => "/bin/false")
        expect(await ai.connect(server, false)).toBe(false)
        expect(ai.status().answer).toBeUndefined()
    })
})
