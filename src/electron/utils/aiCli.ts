// Detects Claude Code and registers the My Worship MCP server with the CLI's own command.
// The API key is in the arguments: never log them, or an exec error (it repeats the command).

import { execFile } from "child_process"
import fs from "fs"
import os from "os"
import path from "path"
import type { AiCliAnswer, AiCliStatus } from "../aiCliLogic"

const NAME = "my-worship"

interface Env {
    env?: NodeJS.ProcessEnv
    home?: string
    platform?: NodeJS.Platform
}

// a GUI app often has a shorter PATH than a terminal, so the default install folders are checked too
export function findClaude({ env = process.env, home = os.homedir(), platform = process.platform }: Env = {}) {
    const win = platform === "win32"
    const dirs = [...(env.PATH || env.Path || "").split(path.delimiter), path.join(home, ".local", "bin"), path.join(home, ".claude", "local"), ...(win ? [path.join(env.APPDATA || "", "npm")] : ["/usr/local/bin", "/opt/homebrew/bin"])]
    const names = win ? ["claude.exe", "claude.cmd"] : ["claude"]
    for (const dir of dirs) {
        if (!path.isAbsolute(dir)) continue
        for (const name of names) {
            const file = path.join(dir, name)
            if (fs.existsSync(file) && fs.statSync(file).isFile()) return file
        }
    }
    return ""
}

export interface McpServer {
    command: string
    script: string
    url: string
    key: string
}

// the app's own exe runs the script as Node, so the PC does not need Node installed
export function addArgs({ command, script, url, key }: McpServer) {
    const env = ["ELECTRON_RUN_AS_NODE=1", `MYWORSHIP_URL=${url}`, ...(key ? [`MYWORSHIP_KEY=${key}`] : [])]
    return ["mcp", "add", "--scope", "user", NAME, ...env.flatMap((e) => ["-e", e]), "--", command, script]
}

export const removeArgs = ["mcp", "remove", "--scope", "user", NAME]

// a .cmd shim only starts through cmd.exe, where quotes keep everything literal except " and %
export function cliCommand(cli: string, args: string[]) {
    const shell = /\.(cmd|bat)$/i.test(cli)
    if (shell && [cli, ...args].some((a) => /["%\r\n]/.test(a))) return null
    const quote = (a: string) => (shell ? `"${a}"` : a)
    return { file: quote(cli), args: args.map(quote), shell }
}

function run(cli: string, args: string[]) {
    const command = cliCommand(cli, args)
    if (!command) return Promise.resolve(false)
    return new Promise<boolean>((resolve) => {
        execFile(command.file, command.args, { shell: command.shell, timeout: 30000, windowsHide: true }, (err) => resolve(!err))
    })
}

interface Saved {
    answer?: AiCliAnswer
    apiWasOff?: boolean
}

export class AiCli {
    // dir = userData: the answer is per computer, not part of the synced settings
    constructor(
        private dir: string,
        private find = findClaude
    ) {}

    private read(): Saved {
        try {
            return JSON.parse(fs.readFileSync(path.join(this.dir, "ai-cli.json"), "utf8"))
        } catch {
            return {}
        }
    }

    private write(saved: Saved) {
        fs.writeFileSync(path.join(this.dir, "ai-cli.json"), JSON.stringify(saved))
    }

    status(): AiCliStatus {
        return { found: !!this.find(), answer: this.read().answer }
    }

    decline() {
        this.write({ answer: "declined" })
    }

    async connect(server: McpServer, apiWasOff: boolean) {
        const cli = this.find()
        if (!cli) return false
        await run(cli, removeArgs) // "add" refuses an existing name; fails harmlessly the first time
        if (!(await run(cli, addArgs(server)))) return false
        this.write({ answer: "connected", apiWasOff: apiWasOff || this.read().apiWasOff })
        return true
    }

    async disconnect() {
        const cli = this.find()
        if (cli && !(await run(cli, removeArgs))) return { ok: false, apiWasOff: false }
        const apiWasOff = !!this.read().apiWasOff
        this.write({ answer: "disconnected" })
        return { ok: true, apiWasOff }
    }
}

// an AppImage is mounted at a new path on every start, so its script is copied somewhere that stays
export function stableMcp(script: string, userData: string, appImage = process.env.APPIMAGE) {
    if (!appImage) return { command: process.execPath, script }
    const dir = path.join(userData, "mcp")
    fs.mkdirSync(dir, { recursive: true })
    for (const name of [path.basename(script), "openapi.json"]) fs.copyFileSync(path.join(path.dirname(script), name), path.join(dir, name))
    return { command: appImage, script: path.join(dir, path.basename(script)) }
}
