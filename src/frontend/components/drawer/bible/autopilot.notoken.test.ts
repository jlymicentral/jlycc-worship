// No-token rule guard: verse detection and song follow must stay pure local code.
// Fails if any detection/follow file calls the network or an AI/LLM API, or imports a module that does.
import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

// repo root, independent of where vitest is started
const ROOT = path.resolve(__dirname, "../../../../..")
const DETECTION = [
    "src/frontend/components/drawer/bible/autopilot.ts",
    "src/frontend/components/drawer/bible/autopilotCore.ts",
    "src/frontend/components/drawer/bible/autopilotSample.ts",
    "src/frontend/components/drawer/bible/bibleFast.ts",
    "src/frontend/components/drawer/bible/listenDetector.ts",
    "src/frontend/converters/bibleQuery.ts",
    "scripts/replay-transcript.mjs"
]
// the panel may only talk to the local speech-to-text model (status, download, listen)
const PANEL = "src/frontend/components/drawer/bible/AutopilotPanel.svelte"
const ALLOWED_PANEL_CHANNELS = new Set(["AI_GET_STATUS", "AI_SETUP", "AI_LISTEN_START", "AI_LISTEN_STOP", "AI_AUDIO_DATA"])

const NETWORK = /\bfetch\s*\(|XMLHttpRequest|new\s+WebSocket|EventSource|https?:\/\/|socket\.io|navigator\.sendBeacon/
const AI_CALL = /\b(openai|anthropic|gemini|ollama|completeLLM|AI_LLM_COMPLETE|embedding|AiManager)\b/i
const BAD_IMPORT = /^(node:)?(http|https|net|tls|dgram)$|axios|undici|openai|anthropic|@google\/generative|ollama|\/ai\/(llm|manager|chat)|\/IPC\/main$/

const read = (f: string) => fs.readFileSync(path.join(ROOT, f), "utf8")
const importsOf = (src: string) => [...src.matchAll(/(?:from\s+|import\s*\(\s*|require\s*\(\s*)["']([^"']+)["']/g)].map((m) => m[1])
const code = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")

describe("no-token rule: autopilot and Bible lane are local only", () => {
    for (const f of DETECTION) {
        it(f, () => {
            const src = read(f)
            expect(code(src)).not.toMatch(NETWORK)
            expect(code(src)).not.toMatch(AI_CALL)
            expect(importsOf(src).filter((i) => BAD_IMPORT.test(i))).toEqual([])
            expect(code(src)).not.toMatch(/\b(requestMain|sendMain)\s*\(/)
        })
    }
    it(PANEL + " only uses local speech-to-text channels", () => {
        const src = code(read(PANEL))
        expect(src).not.toMatch(NETWORK)
        expect(src).not.toMatch(AI_CALL)
        const channels = [...src.matchAll(/(?:requestMain|sendMain)\(\s*Main\.(\w+)/g)].map((m) => m[1])
        expect(channels.filter((c) => !ALLOWED_PANEL_CHANNELS.has(c))).toEqual([])
    })
    it("the speech engine is the local model", () => {
        expect(read("src/frontend/ai/stt/stt.ts")).toMatch(/\|\|\s*"nemotron"/)
        expect(code(read("src/electron/ai/stt/SpeechToTextManager.ts"))).not.toMatch(NETWORK)
    })
})
