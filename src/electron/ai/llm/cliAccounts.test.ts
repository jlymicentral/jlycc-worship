import fs from "fs"
import os from "os"
import path from "path"
import { afterEach, describe, expect, it, vi } from "vitest"
import { cliCommand } from "../../utils/aiCli"
import { CLI_ACCOUNT_ORDER, CLI_SPECS, CliAccountsManager } from "./cliAccounts"

const dirs: string[] = []
function mkTmp() {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "mw-cli-acc-"))
    dirs.push(d)
    return d
}

afterEach(() => {
    while (dirs.length) fs.rmSync(dirs.pop()!, { recursive: true, force: true })
})

describe("CliAccountsManager (QA 109 regressions)", () => {
    it("109-H1/H2/H4: disables Codex, removes gemini binary (keeps agy), and enforces strict tool-free flags for Claude", () => {
        expect(CLI_ACCOUNT_ORDER).toEqual(["gemini", "claude"])
        expect(CLI_ACCOUNT_ORDER).not.toContain("chatgpt")
        expect(CLI_SPECS.chatgpt.binaries).toEqual([])
        expect(CLI_SPECS.gemini.binaries).toEqual(["agy"])

        const agyArgs = CLI_SPECS.gemini.buildPromptArgs("agy", "Reply with OK", false)
        expect(agyArgs).toContain("--mode")
        expect(agyArgs).toContain("plan")
        expect(agyArgs).toContain("--sandbox")
        expect(agyArgs[agyArgs.indexOf("-p") + 1]).toBe("Reply with OK")
        // Windows .cmd shim safely strips newlines/quotes
        const agyCmdArgs = CLI_SPECS.gemini.buildPromptArgs("agy", 'Line 1\n"Line 2"', true)
        expect(cliCommand("C:\\npm\\agy.cmd", agyCmdArgs)).not.toBeNull()

        const claudeArgs = CLI_SPECS.claude.buildPromptArgs("claude", "hi", false)
        expect(claudeArgs).toContain("-p")
        expect(claudeArgs).toContain("--tools")
        expect(claudeArgs[claudeArgs.indexOf("--tools") + 1]).toBe("")
        expect(claudeArgs).toContain("--strict-mcp-config")
        expect(claudeArgs).toContain("--setting-sources")
        expect(claudeArgs[claudeArgs.indexOf("--setting-sources") + 1]).toBe("")
        expect(claudeArgs).toContain("--no-session-persistence")
    })

    it("109-H1/H3: runs in a fresh private empty directory and passes multi-line/quoted prompts via stdin (Windows .cmd safe)", async () => {
        let seenCwd = ""
        let seenStdin = ""
        let seenArgs: string[] = []
        const fakeExec = vi.fn(async (_cli: string, args: string[], opts: any) => {
            seenArgs = args
            seenCwd = opts.cwd
            seenStdin = opts.stdin
            expect(fs.existsSync(seenCwd)).toBe(true)
            expect(fs.readdirSync(seenCwd)).toEqual([])
            expect(seenCwd).not.toBe(os.tmpdir())
            return { ok: true, stdout: "OK", stderr: "" }
        })
        const mgr = new CliAccountsManager(mkTmp(), (names) => ({ path: `C:\\Users\\x\\AppData\\Roaming\\npm\\${names[0]}.cmd`, name: names[0] }), fakeExec)
        const res = await mgr.runPrompt("claude", { systemPrompt: 'Rule: "no tools"', prompt: "Line 1\nLine 2" })
        expect(res.ok).toBe(true)
        expect(seenStdin).toContain('Rule: "no tools"')
        expect(seenStdin).toContain("Line 1\nLine 2")
        // Args contain NO newlines or quotes so Windows .cmd cliCommand succeeds
        expect(cliCommand("C:\\npm\\claude.cmd", seenArgs)).not.toBeNull()
        // Private temp dir is cleaned up after run
        expect(fs.existsSync(seenCwd)).toBe(false)
    })

    it("109-H2: rejects disabled Codex connect and runPrompt calls", async () => {
        const mgr = new CliAccountsManager(mkTmp(), () => null)
        expect((await mgr.connect("chatgpt")).ok).toBe(false)
        expect((await mgr.runPrompt("chatgpt", { prompt: "hi" })).ok).toBe(false)
    })

    it("109-M1/M2: never launches Claude.ai login from app; returns native terminal hint", () => {
        const mgr = new CliAccountsManager(mkTmp(), () => null)
        const claudeLogin = mgr.launchLogin("claude")
        expect(claudeLogin.ok).toBe(false)
        expect(claudeLogin.message).toContain("claude auth login")
    })

    it("saves only connected provider id (no tokens) after passing test prompt", async () => {
        const dir = mkTmp()
        const fakeExec = vi.fn(async () => ({ ok: true, stdout: "OK", stderr: "" }))
        const mgr = new CliAccountsManager(dir, (names) => ({ path: `/usr/bin/${names[0]}`, name: names[0] }), fakeExec)
        const okClaude = await mgr.connect("claude")
        expect(okClaude.ok).toBe(true)
        expect(mgr.readConnected()).toEqual(["claude"])
        expect(JSON.parse(fs.readFileSync(path.join(dir, "ai-cli-accounts.json"), "utf8"))).toEqual({ connected: ["claude"] })
        const reply = await mgr.completeAuto({ prompt: "go next" })
        expect(reply?.text).toBe("OK")
        expect(reply?.providerUsed).toBe("anthropic")
    })
})
