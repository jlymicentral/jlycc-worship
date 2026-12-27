import fs from "fs"
import os from "os"
import path from "path"
import { afterEach, describe, expect, it, vi } from "vitest"
import { CLI_SPECS, CliAccountsManager } from "./cliAccounts"

const dirs: string[] = []
function mkTmp() {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "mw-cli-acc-"))
    dirs.push(d)
    return d
}

afterEach(() => {
    while (dirs.length) fs.rmSync(dirs.pop()!, { recursive: true, force: true })
})

describe("CliAccountsManager", () => {
    it("enforces read-only/no-tools flags for every CLI provider", () => {
        const codexArgs = CLI_SPECS.chatgpt.buildPromptArgs("codex", "hi", "/tmp/out.txt")
        expect(codexArgs).toContain("-s")
        expect(codexArgs).toContain("read-only")
        expect(codexArgs).toContain("--ephemeral")
        expect(codexArgs).toContain("--skip-git-repo-check")

        const geminiArgs = CLI_SPECS.gemini.buildPromptArgs("gemini", "hi")
        expect(geminiArgs).toContain("--approval-mode")
        expect(geminiArgs).toContain("plan")

        const agyArgs = CLI_SPECS.gemini.buildPromptArgs("agy", "hi")
        expect(agyArgs).toContain("--mode")
        expect(agyArgs).toContain("plan")
        expect(agyArgs).toContain("--sandbox")

        const claudeArgs = CLI_SPECS.claude.buildPromptArgs("claude", "hi")
        expect(claudeArgs).toContain("-p")
        expect(claudeArgs).toContain("--tools")
        expect(claudeArgs[claudeArgs.indexOf("--tools") + 1]).toBe("")
        expect(claudeArgs).toContain("--no-session-persistence")
    })

    it("returns missing state with install steps when CLI is not installed", async () => {
        const mgr = new CliAccountsManager(mkTmp(), () => null)
        const res = await mgr.connect("chatgpt")
        expect(res.ok).toBe(false)
        expect(res.state).toBe("missing")
        expect(res.installCmd).toContain("@openai/codex")
    })

    it("returns needs_login when test prompt fails with auth error", async () => {
        const fakeExec = vi.fn(async () => ({ ok: false, stdout: "", stderr: "Failed to refresh token: 401 unauthorized" }))
        const mgr = new CliAccountsManager(mkTmp(), (names) => ({ path: `/usr/bin/${names[0]}`, name: names[0] }), fakeExec)
        const res = await mgr.connect("chatgpt")
        expect(res.ok).toBe(false)
        expect(res.state).toBe("needs_login")
        expect(mgr.readConnected()).toEqual([])
    })

    it("saves only connected provider id (no tokens) after a passing test prompt and uses fallback order", async () => {
        const dir = mkTmp()
        const fakeExec = vi.fn(async (cli: string) => {
            if (cli.includes("codex")) return { ok: false, stdout: "", stderr: "rate limited" }
            return { ok: true, stdout: "OK", stderr: "" }
        })
        const mgr = new CliAccountsManager(dir, (names) => ({ path: `/usr/bin/${names[0]}`, name: names[0] }), fakeExec)
        const okClaude = await mgr.connect("claude")
        expect(okClaude.ok).toBe(true)
        expect(mgr.readConnected()).toEqual(["claude"])

        // File contains ONLY the connected provider id, never tokens
        const saved = fs.readFileSync(path.join(dir, "ai-cli-accounts.json"), "utf8")
        expect(JSON.parse(saved)).toEqual({ connected: ["claude"] })

        // completeAuto uses connected claude account
        const reply = await mgr.completeAuto({ prompt: "go next" })
        expect(reply?.text).toBe("OK")
        expect(reply?.providerUsed).toBe("anthropic")
    })
})
