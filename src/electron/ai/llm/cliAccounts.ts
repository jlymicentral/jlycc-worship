// Own-account CLI detection and strictly tool-free/read-only completion.
// Strictly NEVER reads, parses, or stores vendor OAuth/login tokens; only invokes unmodified official CLI binaries.
// `gemini` CLI is excluded per Google Gemini CLI Terms; `agy` (Antigravity CLI) is used for Google Gemini accounts.
// ChatGPT uses the unmodified official OpenAI Codex CLI (`codex login` + `codex exec` in read-only, no-approval, ephemeral, ignore-user-config mode).

import { execFile } from "child_process"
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
    loginCmd: string
    loginHint: string
    allowAppLoginLaunch: boolean
    buildPromptArgs: (binName: string, prompt: string, isCmdShim?: boolean) => string[]
    useStdin: boolean
}

// Active order: Antigravity (Google) -> Claude Code -> ChatGPT (OpenAI Codex CLI)
export const CLI_ACCOUNT_ORDER: CliAccountId[] = ["gemini", "claude", "chatgpt"]

export const CLI_SPECS: Record<CliAccountId, CliSpec> = {
    chatgpt: {
        id: "chatgpt",
        label: "ChatGPT",
        subtitle: "Unmodified OpenAI Codex CLI · read-only mode",
        binaries: ["codex"],
        installCmd: "npm install -g @openai/codex",
        installUrl: "https://developers.openai.com/codex/cli/",
        loginCmd: "codex login",
        loginHint: "Sign in with ChatGPT in your own terminal (`codex login`), then click Connect.",
        allowAppLoginLaunch: false,
        // Read-only sandbox, never prompt/approve writes or escalations, no user config/MCP/rules, no session persistence, prompt via stdin
        useStdin: true,
        buildPromptArgs: () => ["exec", "--sandbox", "read-only", "-c", "approval_policy=never", "--skip-git-repo-check", "--ephemeral", "--ignore-user-config", "--ignore-rules", "--color", "never", "-"]
    },
    gemini: {
        id: "gemini",
        label: "Gemini (Antigravity)",
        subtitle: "Antigravity CLI (agy) · Google sign-in",
        binaries: ["agy"],
        installCmd: "See Antigravity CLI docs",
        installUrl: "https://antigravity.google",
        loginCmd: "agy login",
        loginHint: "Run `agy login` in your terminal, then click Connect.",
        allowAppLoginLaunch: false,
        // 0911-H4: agy reads prompt from -p argument (not stdin); sanitize newlines/quotes only if running via a .cmd shim
        useStdin: false,
        buildPromptArgs: (_bin, prompt, isCmdShim) => {
            const safePrompt = isCmdShim
                ? prompt
                      .replace(/[\r\n]+/g, " ")
                      .replace(/["%]/g, "'")
                      .trim()
                : prompt
            return ["--mode", "plan", "--sandbox", "--output-format", "text", "-p", safePrompt]
        }
    },
    claude: {
        id: "claude",
        label: "Claude",
        subtitle: "Unmodified Claude Code CLI · tool-free mode",
        binaries: ["claude"],
        installCmd: "npm install -g @anthropic-ai/claude-code",
        installUrl: "https://docs.anthropic.com/en/docs/claude-code/overview",
        loginCmd: "claude auth login",
        loginHint: "Sign in to Claude Code in your own terminal (`claude auth login`), then click Connect.",
        allowAppLoginLaunch: false,
        // Strictly tool-free: disables built-ins, MCP servers, and user/project settings/hooks; prompt via stdin
        useStdin: true,
        buildPromptArgs: () => ["-p", "--tools", "", "--strict-mcp-config", "--setting-sources", "", "--output-format", "text", "--no-session-persistence"]
    }
}

interface Env {
    env?: NodeJS.ProcessEnv
    home?: string
    platform?: NodeJS.Platform
}

export function findCliBinary(names: string[], { env = process.env, home = os.homedir(), platform = process.platform }: Env = {}): { path: string; name: string } | null {
    if (!names.length) return null
    const win = platform === "win32"
    const dirs = [...(env.PATH || env.Path || "").split(path.delimiter), path.join(home, ".local", "bin"), path.join(home, ".claude", "local"), ...(win ? [path.join(env.APPDATA || "", "npm"), path.join(env.LOCALAPPDATA || "", "Programs")] : ["/usr/local/bin", "/opt/homebrew/bin"])]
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

export interface ExecOpts {
    stdin?: string
    cwd?: string
    timeoutMs?: number
}

export function runExec(cliPath: string, args: string[], opts: ExecOpts = {}): Promise<{ ok: boolean; stdout: string; stderr: string }> {
    const cmd = cliCommand(cliPath, args)
    if (!cmd) return Promise.resolve({ ok: false, stdout: "", stderr: "Invalid CLI arguments" })
    const timeoutMs = opts.timeoutMs ?? 25000
    const timeoutSecs = Math.max(1, Math.round(timeoutMs / 1000))
    return new Promise((resolve) => {
        let settled = false
        let killTimer: NodeJS.Timeout | null = null
        const finish = (result: { ok: boolean; stdout: string; stderr: string }) => {
            if (settled) return
            settled = true
            clearTimeout(watchdog)
            if (killTimer) clearTimeout(killTimer)
            resolve(result)
        }
        const child = execFile(
            cmd.file,
            cmd.args,
            {
                shell: cmd.shell,
                timeout: timeoutMs,
                maxBuffer: 1024 * 1024,
                cwd: opts.cwd || os.tmpdir(),
                windowsHide: true
            },
            (err, stdout, stderr) => {
                const killed = Boolean(err && (err as NodeJS.ErrnoException & { killed?: boolean }).killed)
                const stderrText = String(stderr || "").trim()
                finish({
                    ok: !err,
                    stdout: String(stdout || "").trim(),
                    stderr: killed && !stderrText ? `Test timed out after ${timeoutSecs}s. Check your internet connection or terminal sign-in, then try again.` : stderrText
                })
            }
        )
        const watchdog = setTimeout(() => {
            try {
                if (process.platform === "win32" && child.pid) {
                    execFile("taskkill", ["/T", "/F", "/PID", String(child.pid)], { windowsHide: true }, () => {})
                } else {
                    child.kill("SIGTERM")
                    killTimer = setTimeout(() => {
                        try {
                            child.kill("SIGKILL")
                        } catch {}
                    }, 500)
                }
            } catch {}
            finish({
                ok: false,
                stdout: "",
                stderr: `Test timed out after ${timeoutSecs}s. Check your internet connection or terminal sign-in, then try again.`
            })
        }, timeoutMs + 250)
        if (child.stdin) {
            if (opts.stdin) child.stdin.write(opts.stdin, "utf8")
            child.stdin.end()
        }
    })
}

async function checkLoggedIn(id: CliAccountId, bin: { path: string; name: string }, exec = runExec): Promise<boolean> {
    if (id === "chatgpt") {
        const res = await exec(bin.path, ["login", "status"], { timeoutMs: 6000 })
        return res.ok && /logged in/i.test(res.stdout) && !/not logged in/i.test(`${res.stdout}\n${res.stderr}`)
    }
    if (id === "claude") {
        const res = await exec(bin.path, ["auth", "status"], { timeoutMs: 6000 })
        if (!res.ok) return false
        try {
            return Boolean(JSON.parse(res.stdout)?.loggedIn)
        } catch {
            return /loggedIn["']?\s*:\s*true/i.test(res.stdout)
        }
    }
    if (bin.name === "agy") {
        const res = await exec(bin.path, ["usage"], { timeoutMs: 6000 })
        return res.ok && !/not logged in|sign in|login required/i.test(`${res.stdout}\n${res.stderr}`)
    }
    return false
}

const AUTH_ERROR_RE = /not logged in|unauthorized|401|failed to refresh token|authentication|auth required|please log out/i

function buildCombinedPrompt(options: LLMCompletionOptions): string {
    const parts: string[] = []
    if (options.systemPrompt) parts.push(options.systemPrompt.trim())
    if (options.jsonSchema) parts.push("Return ONLY valid JSON matching the required schema, with no markdown fences or extra commentary.")
    parts.push(options.prompt.trim())
    return parts.join("\n\n") + "\n"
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
            fs.writeFileSync(this.filePath(), JSON.stringify({ connected: [...new Set(list.filter((id) => CLI_ACCOUNT_ORDER.includes(id)))] }))
        } catch {}
    }

    async detectAll(): Promise<CliAccountStatus[]> {
        const connectedSet = new Set(this.readConnected())
        return Promise.all(
            CLI_ACCOUNT_ORDER.map(async (id) => {
                const spec = CLI_SPECS[id]
                const found = this.find(spec.binaries)
                const installed = Boolean(found)
                const loggedIn = found ? await checkLoggedIn(id, found, this.exec) : false
                return {
                    id,
                    label: spec.label,
                    subtitle: spec.subtitle,
                    installed,
                    loggedIn,
                    connected: installed && connectedSet.has(id),
                    binaryName: found?.name || spec.binaries[0] || "",
                    installCmd: spec.installCmd,
                    installUrl: spec.installUrl,
                    loginCmd: spec.loginCmd
                }
            })
        )
    }

    // Never offers Claude.ai login or spawns headless interactive TTY logins; instructs user to sign in natively.
    launchLogin(id: CliAccountId): { ok: boolean; message: string } {
        const spec = CLI_SPECS[id]
        if (!spec || !CLI_ACCOUNT_ORDER.includes(id)) return { ok: false, message: "This CLI account is disabled." }
        return { ok: false, message: spec.loginHint }
    }

    async runPrompt(id: CliAccountId, options: LLMCompletionOptions, timeoutMs = 25000): Promise<{ ok: boolean; text: string; error?: string; needsLogin?: boolean }> {
        if (!CLI_ACCOUNT_ORDER.includes(id)) {
            return { ok: false, text: "", error: "This CLI account is disabled for safety." }
        }
        const spec = CLI_SPECS[id]
        const found = this.find(spec.binaries)
        if (!found) return { ok: false, text: "", error: `${spec.label} CLI is not installed.` }

        // H1: Run inside a brand-new private empty directory (0o700) so no planted hooks/settings in shared tmpdir can execute
        const privDir = fs.mkdtempSync(path.join(os.tmpdir(), "mw-cli-run-"))
        try {
            try {
                fs.chmodSync(privDir, 0o700)
            } catch {}
            const combined = buildCombinedPrompt(options)
            const isCmdShim = /\.(cmd|bat)$/i.test(found.path)
            const args = spec.buildPromptArgs(found.name, combined.trim(), isCmdShim)
            const res = await this.exec(found.path, args, { stdin: spec.useStdin ? combined : undefined, cwd: privDir, timeoutMs })
            const text = res.stdout.trim()
            if (!res.ok || !text) {
                const errCombined = `${res.stderr}\n${res.stdout}`
                const needsLogin = AUTH_ERROR_RE.test(errCombined)
                return {
                    ok: false,
                    text: "",
                    needsLogin,
                    error: needsLogin ? spec.loginHint : (res.stderr || `${spec.label} did not return a response.`).slice(0, 200)
                }
            }
            return { ok: true, text: options.jsonSchema ? stripJsonFences(text) : text }
        } finally {
            try {
                fs.rmSync(privDir, { recursive: true, force: true })
            } catch {}
        }
    }

    async connect(id: CliAccountId): Promise<{ ok: boolean; state: "connected" | "missing" | "needs_login" | "error"; message: string; installCmd?: string; installUrl?: string }> {
        if (!CLI_ACCOUNT_ORDER.includes(id)) {
            return { ok: false, state: "error", message: "This CLI account is disabled." }
        }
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
                return { ok: false, state: "needs_login", message: test.error || spec.loginHint }
            }
            return { ok: false, state: "error", message: test.error || `${spec.label} test prompt failed.` }
        }

        this.writeConnected([...this.readConnected(), id])
        return { ok: true, state: "connected", message: `${spec.label} connected (tool-free read-only mode).` }
    }

    disconnect(id: CliAccountId): boolean {
        this.writeConnected(this.readConnected().filter((x) => x !== id))
        return true
    }

    async completeAuto(options: LLMCompletionOptions): Promise<LLMCompleteResponse | null> {
        const connected = this.readConnected()
        for (const id of CLI_ACCOUNT_ORDER) {
            if (!connected.includes(id)) continue
            const res = await this.runPrompt(id, options, 25000)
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
