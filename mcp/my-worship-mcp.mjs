#!/usr/bin/env node
/**
 * My Worship MCP Server (zero-dependency JSON-RPC 2.0 over stdio).
 *
 * Environment variables:
 *   MYWORSHIP_URL  Base URL of My Worship REST API (default: http://127.0.0.1:5506)
 *   MYWORSHIP_KEY  API password/key (optional for localhost if unset, required for LAN)
 */
import fs from "node:fs"
import path from "node:path"
import readline from "node:readline"
import { fileURLToPath } from "node:url"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const BASE_URL = (process.env.MYWORSHIP_URL || "http://127.0.0.1:5506").replace(/\/+$/, "")
const API_KEY = (process.env.MYWORSHIP_KEY || "").trim()

function loadSpec() {
    const candidates = [
        path.join(__dirname, "openapi.json"),
        path.join(__dirname, "..", "public", "openapi.json"),
        path.join(__dirname, "..", "build", "public", "openapi.json")
    ]
    for (const candidate of candidates) {
        if (fs.existsSync(candidate)) {
            return JSON.parse(fs.readFileSync(candidate, "utf8"))
        }
    }
    throw new Error("Could not locate openapi.json for My Worship MCP server.")
}

const spec = loadSpec()
const actions = Array.isArray(spec["x-myworship-actions"]) ? spec["x-myworship-actions"] : []
const actionMap = new Map(actions.map((a) => [a.name, a]))

const TOOLS = [
    {
        name: "list_actions",
        description: "List all available My Worship API actions and their descriptions.",
        inputSchema: {
            type: "object",
            properties: {
                filter: { type: "string", description: "Optional substring filter for action name or description." }
            }
        }
    },
    ...actions.map((a) => ({
        name: a.name,
        description: a.description,
        inputSchema: a.inputSchema || { type: "object", properties: {} }
    })),
    // autopilot: friendly names (the API returns data only for actions that start with "get_")
    {
        name: "autopilot_status",
        description: actionMap.get("get_autopilot_status")?.description || "Autopilot state.",
        inputSchema: { type: "object", properties: {} }
    },
    {
        name: "autopilot_replay",
        description: "Replay a recorded transcript file (jsonl, one {s, t} per line: seconds and text) through autopilot with no audio. Nothing is shown on the screens. Returns what autopilot would do.",
        inputSchema: { type: "object", properties: { jsonl_path: { type: "string", description: "Path of the .jsonl transcript on this computer." } }, required: ["jsonl_path"] }
    }
]

// sent in pieces, the API accepts at most 1 MB per request
async function replayFile(file) {
    const lines = fs
        .readFileSync(file, "utf8")
        .split("\n")
        .filter((l) => l.trim())
        .map((l) => JSON.parse(l))
    const found = []
    for (let i = 0; i < lines.length; i += 500) {
        const part = await callRestAction("get_autopilot_replay", { lines: lines.slice(i, i + 500), start: i === 0 })
        found.push(...(Array.isArray(part) ? part : []))
    }
    return { lines: lines.length, actions: found.length, timeline: found }
}

// My Worship lets only one AI app control the screens, so each call says who is asking
let appName = "AI app"

async function callRestAction(action, args = {}) {
    const headers = { "Content-Type": "application/json", "x-myworship-ai": appName }
    if (API_KEY) {
        headers.Authorization = `Bearer ${API_KEY}`
        headers["x-api-key"] = API_KEY
    }

    const res = await fetch(`${BASE_URL}/`, {
        method: "POST",
        headers,
        body: JSON.stringify({ action, ...args })
    })

    if (res.status === 204) {
        return { ok: true, status: 204, action }
    }

    const text = await res.text()
    let data = text
    try {
        data = text ? JSON.parse(text) : {}
    } catch {
        // leave as plain text
    }

    if (!res.ok) {
        const msg = typeof data === "object" && data?.error ? data.error : `HTTP ${res.status}`
        throw new Error(msg)
    }

    return data
}

function send(message) {
    process.stdout.write(JSON.stringify(message) + "\n")
}

async function handleRequest(msg) {
    if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0") return
    const { id, method, params } = msg

    // Notifications (no id) require no response
    if (id === undefined || id === null) return

    try {
        if (method === "initialize") {
            appName = String(params?.clientInfo?.name || "").replace(/[^\x20-\x7e]/g, "").trim() || appName
            send({
                jsonrpc: "2.0",
                id,
                result: {
                    protocolVersion: params?.protocolVersion || "2024-11-05",
                    capabilities: { tools: {} },
                    serverInfo: {
                        name: "my-worship",
                        version: spec.info?.version || "0.5.0"
                    }
                }
            })
            return
        }

        if (method === "ping") {
            send({ jsonrpc: "2.0", id, result: {} })
            return
        }

        if (method === "tools/list") {
            send({ jsonrpc: "2.0", id, result: { tools: TOOLS } })
            return
        }

        if (method === "tools/call") {
            const toolName = String(params?.name || "")
            const args = params?.arguments && typeof params.arguments === "object" ? params.arguments : {}

            if (toolName === "list_actions") {
                const q = String(args.filter || "").trim().toLowerCase()
                const filtered = actions
                    .filter((a) => !q || a.name.toLowerCase().includes(q) || a.description.toLowerCase().includes(q))
                    .map((a) => ({ name: a.name, description: a.description }))
                send({
                    jsonrpc: "2.0",
                    id,
                    result: {
                        content: [{ type: "text", text: JSON.stringify({ count: filtered.length, actions: filtered }, null, 2) }]
                    }
                })
                return
            }

            if (toolName === "autopilot_status" || toolName === "autopilot_replay") {
                try {
                    const result = toolName === "autopilot_status" ? await callRestAction("get_autopilot_status", {}) : await replayFile(String(args.jsonl_path || ""))
                    send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] } })
                } catch (err) {
                    send({ jsonrpc: "2.0", id, result: { isError: true, content: [{ type: "text", text: `Error calling ${toolName}: ${err?.message || err}` }] } })
                }
                return
            }

            if (!actionMap.has(toolName)) {
                send({
                    jsonrpc: "2.0",
                    id,
                    result: {
                        isError: true,
                        content: [{ type: "text", text: `Unknown tool: ${toolName}` }]
                    }
                })
                return
            }

            try {
                const result = await callRestAction(toolName, args)
                send({
                    jsonrpc: "2.0",
                    id,
                    result: {
                        content: [{ type: "text", text: JSON.stringify(result, null, 2) }]
                    }
                })
            } catch (err) {
                send({
                    jsonrpc: "2.0",
                    id,
                    result: {
                        isError: true,
                        content: [{ type: "text", text: `Error calling ${toolName}: ${err?.message || err}` }]
                    }
                })
            }
            return
        }

        send({
            jsonrpc: "2.0",
            id,
            error: { code: -32601, message: `Method not found: ${method}` }
        })
    } catch (err) {
        send({
            jsonrpc: "2.0",
            id,
            error: { code: -32603, message: err?.message || "Internal error" }
        })
    }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity })
rl.on("line", (line) => {
    const trimmed = line.trim()
    if (!trimmed) return
    try {
        const msg = JSON.parse(trimmed)
        void handleRequest(msg)
    } catch {
        send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } })
    }
})
