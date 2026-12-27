// Own-account CLI detection, vendor-native login launch, and read-only/no-tools completion.
// Strictly NEVER reads, parses, or stores vendor OAuth/login tokens; only invokes official CLI binaries.

import { execFile, spawn } from "child_process"
import fs from "fs"
import os from "os"
import path from "path"
import type { CliAccountId, CliAccountStatus, LLMCompleteResponse, LLMCompletionOptions } from "../../../types/ai/Ai"
import { cliCommand } from "../../utils/aiCli"

interface CliSpec {
    id: CliAccountId
    label: string
    subtitle: string
    binaries: string[]
    installCmd: string
    installUrl: string
    loginArgs: (binName: string) => string[]
    buildPromptArgs: (binName: string, prompt: string, outFile?: string) => string[]
}

export const CLI_ACCOUNT_ORDER: CliAccountId[] = ["chatgpt", "gemini", "claude"]

export const CLI_SPECS: Record<CliAccountId, CliSpec> = {
    chatgpt: {
        id: "chatgpt",
        label: "ChatGPT",
        subtitle: "Codex CLI · Sign in with ChatGPT",
        binaries: ["codex"],
        installCmd: "npm install -g @openai/codex",
        installUrl: "https://developers.openai.com/codex/cli",
        loginArgs: () => ["login"],
        // Read-only sandbox, ephemeral session, no repo check, last message written to temp file
        buildPromptArgs: (_bin, prompt, outFile) => [
            "exec",
            "-s",
            "read-only",
            "--skip-git-repo-check",
            "--ephemeral",
            "--color",
            "never",
            ...(outFile ? ["-o", outFile] : []),
            prompt
        ]
    },
    gemini: {
        id: "gemini",
        label: "Gemini",
        subtitle: "Gemini / Antigravity CLI · Google sign-in",
        binaries: ["gemini", "agy"],
        installCmd: "npm install -g @google/gemini-cli",
        installUrl: "https://github.com/google-gemini/gemini-cli",
        loginArgs: (bin) => (bin.startsWith("agy") ? ["login"] : []),
        // Read-only plan mode (no edits, no shell commands)
        buildPromptArgs: (bin, prompt) =>
            bin.startsWith("agy")
                ? ["--mode", "plan", "--sandbox", "--output-format", "text", "-p", prompt]
                : ["--approval-mode", "plan", "--output-format", "text", "-p", prompt]
    },
    claude: {
        id: "claude",
        label: "Claude",
        subtitle: "Claude Code CLI · Claude account",
        binaries: ["claude"],
        installCmd: "npm install -g @anthropic-ai/claude-code",
        installUrl: "https://docs.anthropic.com/en/docs/claude-code/overview",
        loginArgs: () => ["login"],
        // Explicit no-tools non-interactive print mode
        buildPromptArgs: (_bin, prompt) => ["-p", "--tools", "", "--output-format", "text", "--no-session-persistence", prompt]
    }
}

interface Env {
    env?: NodeJS.ProcessEnv
    home?: string
    platform?: NodeJS.Platform
}

export function findCliBinary(names: string[], { env = process.env, home = os.homedir(), platform = process.platform }: Env = {}): { path: string; name: string } | null {
    const win = platform === "win32"
    const dirs = [
        ...(env.PATH || env.Path || "").split(path.delimiter),
        path.join(home, ".local", "bin"),
        path.join(home, ".claude", "local"),
        ...(win ? [path.join(env.APPDATA || "", "npm"), path.join(env.LOCALAPPDATA || "", "Programs")] : ["/usr/local/bin", "/opt/homebrew/bin"])
    ]
    for (const base of names) {
        const candidates = win ? [`${base}.exe`, `${base}.cmd`, `${base}.bat`] : [base]
        for (const dir of dirs) {
            if (!dir || !path.isAbsolute(dir)) continue
            for (const c of candidates) {
                const file = path.join(dir, c)
                try {
                    if (fs.existsSync(file) && fs.statSync(file).isFile()) return { path: file, name: base }
                } catch {}
            }
        }
    }
    return null
}

function runExec(cliPath: string, args: string[], timeoutMs = 25000): Promise<{ ok: boolean; stdout: string; stderr: string }> {
    const cmd = cliCommand(cliPath, args)
    if (!cmd) return Promise.resolve({ ok: false, stdout: "", stderr: "Invalid CLI arguments" })
    return new Promise((resolve) => {
        const child = execFile(
            cmd.file,
            cmd.args,
            {
                shell: cmd.shell,
                timeout: timeoutMs,
                maxBuffer: 1024 * 1024,
                cwd: os.tmpdir(),
                windowsHide: true
            },
            (err, stdout, stderr) => {
                resolve({ ok: !err, stdout: String(stdout || "").trim(), stderr: String(stderr || "").trim() })
            }
        )
        child.stdin?.end()
    })
}

async function checkLoggedIn(id: CliAccountId, bin: { path: string; name: string }): Promise<boolean> {
    if (id === "chatgpt") {
        const res = await runExec(bin.path, ["login", "status"], 6000)
        return res.ok && /logged in/i.test(`${res.stdout}\n${res.stderr}`)
    }
    if (id === "claude") {
        const res = await runExec(bin.path, ["auth", "status"], 6000)
        if (!res.ok) return false
        try {
            return Boolean(JSON.parse(res.stdout)?.loggedIn)
        } catch {
            return /loggedIn["']?\s*:\s*true/i.test(res.stdout)
        }
    }
    // gemini / agy: no non-invasive auth-status subcommand on gemini; agy has `usage`
    if (bin.name === "agy") {
        const res = await runExec(bin.path, ["usage"], 6000)
        return res.ok && !/not logged in|sign in|login required/i.test(`${res.stdout}\n${res.stderr}`)
    }
    // gemini CLI installed; real test prompt confirms login
    return true
}

const AUTH_ERROR_RE = /not logged in|login|sign in|unauthorized|401|failed to refresh token|authentication|auth required|please log out/i

function buildCombinedPrompt(options: LLMCompletionOptions): string {
    const parts: string[] = []
    if (options.systemPrompt) parts.push(options.systemPrompt.trim())
    if (options.jsonSchema) parts.push("Return ONLY valid JSON matching the required schema, with no markdown fences or extra commentary.")
    parts.push(options.prompt.trim())
    return parts.join("\n\n")
}

function stripJsonFences(text: string): string {
    const trimmed = text.trim()
    const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)
    return match ? match[1].trim() : trimmed
}

interface SavedAccounts {
    connected: CliAccountId[]
}

export class CliAccountsManager {
    constructor(
        private dir: string,
        private find = findCliBinary,
        private exec = runExec
    ) {}

    private filePath() {
        return path.join(this.dir, "ai-cli-accounts.json")
    }

    readConnected(): CliAccountId[] {
        try {
            const raw = JSON.parse(fs.readFileSync(this.filePath(), "utf8")) as SavedAccounts
            return Array.isArray(raw.connected) ? raw.connected.filter((id): id is CliAccountId => CLI_ACCOUNT_ORDER.includes(id)) : []
        } catch {
            return []
        }
    }

    private writeConnected(list: CliAccountId[]) {
        try {
            fs.mkdirSync(this.dir, { recursive: true })
            fs.writeFileSync(this.filePath(), JSON.stringify({ connected: [...new Set(list)] }))
        } catch {}
    }

    async detectAll(): Promise<CliAccountStatus[]> {
        const connectedSet = new Set(this.readConnected())
        return Promise.all(
            CLI_ACCOUNT_ORDER.map(async (id) => {
                const spec = CLI_SPECS[id]
                const found = this.find(spec.binaries)
                const installed = Boolean(found)
                const loggedIn = found ? await checkLoggedIn(id, found) : false
                return {
                    id,
                    label: spec.label,
                    subtitle: spec.subtitle,
                    installed,
                    loggedIn,
                    connected: installed && connectedSet.has(id),
                    binaryName: found?.name || spec.binaries[0],
                    installCmd: spec.installCmd,
                    installUrl: spec.installUrl
                }
            })
        )
    }

    launchLogin(id: CliAccountId): { ok: boolean; message: string } {
        const spec = CLI_SPECS[id]
        const found = this.find(spec.binaries)
        if (!found) return { ok: false, message: `${spec.label} CLI is not installed.` }
        const args = spec.loginArgs(found.name)
        try {
            if (process.platform === "win32") {
                const child = spawn("cmd.exe", ["/c", "start", "", found.path, ...args], { detached: true, stdio: "ignore", windowsHide: false })
                child.unref()
            } else if (process.platform === "darwin") {
                const cmd = [found.path, ...args].map((a) => `'${a.replace(/'/g, "'\\''")}'`).join(" ")
                const child = spawn("osascript", ["-e", `tell application "Terminal" to do script "${cmd}"`], { detached: true, stdio: "ignore" })
                child.unref()
            } else {
                const child = spawn(found.path, args, { detached: true, stdio: "ignore", cwd: os.tmpdir() })
                child.unref()
            }
            return { ok: true, message: `Opened ${spec.label} sign-in. Complete login, then click Connect again.` }
        } catch (err: any) {
            return { ok: false, message: err?.message || `Could not launch ${spec.label} login.` }
        }
    }

    async runPrompt(id: CliAccountId, options: LLMCompletionOptions, timeoutMs = 25000): Promise<{ ok: boolean; text: string; error?: string; needsLogin?: boolean }> {
        const spec = CLI_SPECS[id]
        const found = this.find(spec.binaries)
        if (!found) return { ok: false, text: "", error: `${spec.label} CLI is not installed.` }

        const combined = buildCombinedPrompt(options)
        let outFile: string | undefined
        if (id === "chatgpt") {
            outFile = path.join(os.tmpdir(), `mw-codex-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.txt`)
        }
        try {
            const args = spec.buildPromptArgs(found.name, combined, outFile)
            const res = await this.exec(found.path, args, timeoutMs)
            let text = res.stdout
            if (outFile && fs.existsSync(outFile)) {
                const fileText = fs.readFileSync(outFile, "utf8").trim()
                if (fileText) text = fileText
            }
            const errCombined = `${res.stderr}\n${res.stdout}`
            if (!res.ok || !text || AUTH_ERROR_RE.test(res.stderr)) {
                const needsLogin = AUTH_ERROR_RE.test(errCombined)
                return {
                    ok: false,
                    text: "",
                    needsLogin,
                    error: needsLogin ? `${spec.label} is not signed in. Click Sign in and try again.` : (res.stderr || `${spec.label} did not return a response.`).slice(0, 200)
                }
            }
            return { ok: true, text: options.jsonSchema ? stripJsonFences(text) : text }
        } finally {
            if (outFile) {
                try {
                    fs.rmSync(outFile, { force: true })
                } catch {}
            }
        }
    }

    async connect(id: CliAccountId): Promise<{ ok: boolean; state: "connected" | "missing" | "needs_login" | "error"; message: string; installCmd?: string; installUrl?: string }> {
        const spec = CLI_SPECS[id]
        const found = this.find(spec.binaries)
        if (!found) {
            return {
                ok: false,
                state: "missing",
                message: `${spec.label} CLI not found. Install it first, then click Connect.`,
                installCmd: spec.installCmd,
                installUrl: spec.installUrl
            }
        }

        const test = await this.runPrompt(id, { prompt: "Reply with exactly: OK" }, 25000)
        if (!test.ok) {
            if (test.needsLogin) {
                return { ok: false, state: "needs_login", message: test.error || `Please sign in to ${spec.label} first.` }
            }
            return { ok: false, state: "error", message: test.error || `${spec.label} test prompt failed.` }
        }

        this.writeConnected([...this.readConnected(), id])
        return { ok: true, state: "connected", message: `${spec.label} connected (read-only mode).` }
    }

    disconnect(id: CliAccountId): boolean {
        this.writeConnected(this.readConnected().filter((x) => x !== id))
        return true
    }

    async completeAuto(options: LLMCompletionOptions): Promise<LLMCompleteResponse | null> {
        const connected = this.readConnected()
        for (const id of CLI_ACCOUNT_ORDER) {
            if (!connected.includes(id)) continue
            const res = await this.runPrompt(id, options, 30000)
            if (res.ok && res.text) {
                const providerMap: Record<CliAccountId, "openai" | "google" | "anthropic"> = {
                    chatgpt: "openai",
                    gemini: "google",
                    claude: "anthropic"
                }
                return {
                    text: res.text,
                    providerUsed: providerMap[id],
                    modelUsed: `${CLI_SPECS[id].label} account`
                }
            }
        }
        return null
    }
}

let singleton: CliAccountsManager | null = null
export function getCliAccountsManager(userDataDir?: string): CliAccountsManager {
    if (!singleton) singleton = new CliAccountsManager(userDataDir || os.tmpdir())
    return singleton
}
