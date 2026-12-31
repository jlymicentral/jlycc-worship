import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import http from "node:http"
import path from "node:path"
import { spawn } from "node:child_process"
import { fileURLToPath } from "node:url"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, "..")
const API_TS = path.join(ROOT, "src/frontend/components/actions/api.ts")
const OPENAPI_PATH = path.join(ROOT, "public/openapi.json")
const MCP_SCRIPT = path.join(ROOT, "mcp/my-worship-mcp.mjs")
const API_SERVER_TS = path.join(ROOT, "src/electron/utils/api.ts")

function extractActionNamesFromTs() {
    const src = fs.readFileSync(API_TS, "utf8")
    const start = src.indexOf("export const API_ACTIONS = {")
    const end = src.indexOf("/// RECEIVER / SENDER ///", start)
    const block = src.slice(start, end)
    const names = []
    for (const line of block.split("\n")) {
        const m = line.match(/^\s+([a-z][a-z0-9_]*)\s*:\s*\(/)
        if (m) names.push(m[1])
    }
    return names
}

function runMcpSession(requests, env = {}) {
    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [MCP_SCRIPT], {
            env: { ...process.env, ...env },
            stdio: ["pipe", "pipe", "pipe"]
        })

        let stdout = ""
        let stderr = ""
        child.stdout.on("data", (chunk) => (stdout += chunk.toString()))
        child.stderr.on("data", (chunk) => (stderr += chunk.toString()))
        child.on("error", reject)
        child.on("close", (code) => {
            const messages = stdout
                .split("\n")
                .map((l) => l.trim())
                .filter(Boolean)
                .map((l) => JSON.parse(l))
            resolve({ code, messages, stderr })
        })

        for (const req of requests) {
            child.stdin.write(JSON.stringify(req) + "\n")
        }
        // Allow async tools/call fetch to settle before closing stdin
        setTimeout(() => child.stdin.end(), 150)
    })
}

test("openapi.json contains every API_ACTIONS key, securitySchemes, and 10 examples", () => {
    const actionNames = extractActionNamesFromTs()
    assert.ok(actionNames.length >= 150, `Expected >=150 actions, got ${actionNames.length}`)

    const spec = JSON.parse(fs.readFileSync(OPENAPI_PATH, "utf8"))
    assert.equal(spec.openapi, "3.1.0")
    assert.ok(spec.components?.securitySchemes?.bearerAuth)
    assert.ok(spec.components?.securitySchemes?.apiKeyAuth)

    const specActionNames = new Set(spec["x-myworship-actions"].map((a) => a.name))
    for (const name of actionNames) {
        assert.ok(specActionNames.has(name), `Missing action in x-myworship-actions: ${name}`)
        assert.ok(spec.components?.schemas?.[`Action_${name}`], `Missing schema Action_${name}`)
    }

    const examples = spec.paths?.["/"]?.post?.requestBody?.content?.["application/json"]?.examples || {}
    assert.ok(Object.keys(examples).length >= 10, "Expected at least 10 action examples")
    for (const required of ["next_slide", "previous_slide", "start_show", "clear_all", "id_select_project"]) {
        assert.ok(examples[required], `Missing example for ${required}`)
    }
})

test("api.ts enforces localhost default bind, LAN password guard, timingSafeEqual, rate limit, no CORS, and blocked fs actions", () => {
    const src = fs.readFileSync(API_SERVER_TS, "utf8")
    assert.match(src, /timingSafeEqual/)
    assert.match(src, /createAuthRateLimiter/)
    assert.match(src, /429/)
    assert.match(src, /if \(allowLan && !apiPassword\)/)
    assert.match(src, /const bindHost = allowLan \? "0\.0\.0\.0" : "127\.0\.0\.1"/)
    assert.match(src, /cors: \{ origin: false \}/)
    assert.match(src, /app\.get\("\/openapi\.json"/)
    assert.match(src, /isBlockedAction\(data\)/)
    assert.equal(src.includes("app.use(cors("), false)
    // Finding 1: WS and OSC must enforce authLimiter and isBlockedAction
    const wsBlock = src.slice(src.indexOf('socket.on("data"'), src.indexOf('socket.on("disconnect"'))
    assert.match(wsBlock, /authLimiter\.check\(/)
    assert.match(wsBlock, /authLimiter\.fail\(/)
    assert.match(wsBlock, /isBlockedAction\(parsedData\)/)
    const oscBlock = src.slice(src.indexOf('const onOscMessage'), src.indexOf('osc.on("open"'))
    assert.match(oscBlock, /authLimiter\.check\(/)
    assert.match(oscBlock, /authLimiter\.fail\(/)
    assert.match(oscBlock, /isBlockedAction\(payload\)/)
    // Finding 2: reject absolute/UNC/drive paths
    assert.match(src, /path\.isAbsolute\(rawPath\)/)
    assert.match(src, /WIN_ABS_OR_UNC_RE/)
    // Finding 3: REST auth must not read req.query
    const restBlock = src.slice(src.indexOf('app.all("/"'), src.indexOf("// Open Sound Control"))
    assert.equal(/getAuthToken\([^)]*req\.query/.test(restBlock), false)
    // Finding 6: Socket.IO uses dedicated http.createServer (not shared Express app)
    assert.equal(src.includes("http.createServer(app)"), false)
})

test("MCP stdio handshake: initialize, tools/list (all actions + list_actions), tools/call next_slide with Bearer auth", async () => {
    const received = []
    const secret = "test-secret-123"
    const mockServer = http.createServer((req, res) => {
        let body = ""
        req.on("data", (c) => (body += c.toString()))
        req.on("end", () => {
            if (req.url === "/openapi.json" && req.method === "GET") {
                res.writeHead(200, { "Content-Type": "application/json" })
                res.end(fs.readFileSync(OPENAPI_PATH, "utf8"))
                return
            }
            const auth = req.headers.authorization || ""
            if (auth !== `Bearer ${secret}`) {
                res.writeHead(401, { "Content-Type": "application/json" })
                res.end(JSON.stringify({ status: 401, error: "Unauthorized" }))
                return
            }
            received.push({ headers: req.headers, body: JSON.parse(body || "{}") })
            res.writeHead(204)
            res.end()
        })
    })

    await new Promise((resolve) => mockServer.listen(0, "127.0.0.1", resolve))
    const { port } = mockServer.address()

    try {
        // 1. Unauthenticated request must return 401
        const unauthRes = await fetch(`http://127.0.0.1:${port}/`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "next_slide" })
        })
        assert.equal(unauthRes.status, 401)

        // 2. Authenticated MCP session
        const { code, messages, stderr } = await runMcpSession(
            [
                { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05" } },
                { jsonrpc: "2.0", method: "notifications/initialized" },
                { jsonrpc: "2.0", id: 2, method: "tools/list" },
                { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "next_slide", arguments: {} } },
                { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "list_actions", arguments: { filter: "slide" } } }
            ],
            { MYWORSHIP_URL: `http://127.0.0.1:${port}`, MYWORSHIP_KEY: secret }
        )

        assert.equal(code, 0, `MCP exited ${code}: ${stderr}`)
        const byId = new Map(messages.map((m) => [m.id, m]))

        assert.equal(byId.get(1)?.result?.serverInfo?.name, "my-worship")
        const tools = byId.get(2)?.result?.tools || []
        const toolNames = new Set(tools.map((t) => t.name))
        const tsActions = extractActionNamesFromTs()
        assert.ok(toolNames.has("list_actions"), "Missing list_actions tool")
        for (const name of tsActions) {
            assert.ok(toolNames.has(name), `Missing MCP tool: ${name}`)
        }

        const nextSlideResult = byId.get(3)?.result
        assert.equal(nextSlideResult?.isError, undefined)
        assert.equal(received.length, 1)
        assert.equal(received[0].body.action, "next_slide")
        assert.equal(received[0].headers.authorization, `Bearer ${secret}`)
        assert.equal(received[0].headers["x-api-key"], secret)

        const listPayload = JSON.parse(byId.get(4)?.result?.content?.[0]?.text || "{}")
        assert.ok(listPayload.count >= 5, "Expected filtered slide actions")
    } finally {
        await new Promise((resolve) => mockServer.close(resolve))
    }
})

const SETUP_TOOLS = {
    get_status: [],
    set_church_info: [],
    import_easyworship: [],
    import_songs_from_text: ["songs"],
    get_outputs: [],
    set_output: ["id"],
    get_bibles: [],
    set_bible: [],
    set_stage_message: ["text"],
    trigger_failsafe: [],
    show_bible: ["reference"],
    get_songs: [],
    add_song_to_service: ["song"],
    make_service: ["name", "items"]
}

test("first-time setup tools exist with schemas, forward their arguments with the API password, and are never blocked", async () => {
    const spec = JSON.parse(fs.readFileSync(OPENAPI_PATH, "utf8"))
    const byName = new Map(spec["x-myworship-actions"].map((a) => [a.name, a]))
    for (const [name, required] of Object.entries(SETUP_TOOLS)) {
        const tool = byName.get(name)
        assert.ok(tool, `Missing setup tool ${name}`)
        for (const key of required) assert.ok(tool.inputSchema.required?.includes(key), `${name} should require ${key}`)
    }
    assert.deepEqual(byName.get("make_service").inputSchema.properties.items, { type: "array", items: { type: "string" } })

    // none of the names or the argument keys trips the blocked-action filter used by REST, WS and OSC
    const src = fs.readFileSync(API_SERVER_TS, "utf8")
    const blocked = new RegExp(src.match(/const BLOCKED_ACTION_RE = \/(.*)\/i/)[1], "i")
    for (const name of Object.keys(SETUP_TOOLS)) assert.equal(blocked.test(name), false, `${name} is blocked`)

    const received = []
    const secret = "setup-secret"
    const mockServer = http.createServer((req, res) => {
        let body = ""
        req.on("data", (c) => (body += c.toString()))
        req.on("end", () => {
            if (req.headers.authorization !== `Bearer ${secret}`) {
                res.writeHead(401)
                return res.end("{}")
            }
            received.push(JSON.parse(body || "{}"))
            res.writeHead(200, { "Content-Type": "application/json" })
            res.end(JSON.stringify({ version: "x", songs: 3 }))
        })
    })
    await new Promise((resolve) => mockServer.listen(0, "127.0.0.1", resolve))
    try {
        const call = (id, name, args) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } })
        const { messages } = await runMcpSession(
            [
                call(1, "get_status", {}),
                call(2, "show_bible", { reference: "John 3:16", live: false }),
                call(3, "make_service", { name: "Sunday", items: ["Amazing Grace", "How Firm a Foundation"] }),
                call(4, "not_a_tool", {})
            ],
            { MYWORSHIP_URL: `http://127.0.0.1:${mockServer.address().port}`, MYWORSHIP_KEY: secret }
        )
        const byId = new Map(messages.map((m) => [m.id, m]))
        assert.equal(JSON.parse(byId.get(1).result.content[0].text).songs, 3)
        // Deny-by-default: read-only get_status is direct; show_bible and make_service route through get_assistant_tool for in-app confirm
        assert.deepEqual(received.map((r) => r.action), ["get_status", "get_assistant_tool", "get_assistant_tool"])
        assert.equal(received[1].rawAction, "show_bible")
        assert.deepEqual(received[1].args, { reference: "John 3:16", live: false })
        assert.equal(received[2].rawAction, "make_service")
        assert.deepEqual(received[2].args.items, ["Amazing Grace", "How Firm a Foundation"])
        assert.equal(byId.get(4).result.isError, true)
    } finally {
        await new Promise((resolve) => mockServer.close(resolve))
    }
})

test("autopilot MCP tools: status and set map to API actions, replay reads a jsonl file and sends it in pieces", async () => {
    const received = []
    const secret = "ap-secret"
    const mockServer = http.createServer((req, res) => {
        let body = ""
        req.on("data", (c) => (body += c.toString()))
        req.on("end", () => {
            if (req.headers.authorization !== `Bearer ${secret}`) {
                res.writeHead(401)
                return res.end("{}")
            }
            const msg = JSON.parse(body || "{}")
            received.push(msg)
            res.writeHead(200, { "Content-Type": "application/json" })
            res.end(JSON.stringify(msg.action === "get_autopilot_replay" ? msg.lines.map((l) => ({ at: l.s, kind: "verse", label: l.t })) : { mode: "suggest" }))
        })
    })
    await new Promise((resolve) => mockServer.listen(0, "127.0.0.1", resolve))
    const file = path.join(ROOT, "tests/fixtures/service-transcript.jsonl")
    try {
        const call = (id, name, args) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } })
        const { messages } = await runMcpSession(
            [{ jsonrpc: "2.0", id: 1, method: "tools/list" }, call(2, "autopilot_status", {}), call(3, "autopilot_set", { mode: "suggest" }), call(4, "autopilot_replay", { jsonl_path: file }), call(5, "autopilot_replay", { jsonl_path: "/does/not/exist.jsonl" })],
            { MYWORSHIP_URL: `http://127.0.0.1:${mockServer.address().port}`, MYWORSHIP_KEY: secret }
        )
        const byId = new Map(messages.map((m) => [m.id, m]))
        const names = new Set(byId.get(1).result.tools.map((t) => t.name))
        for (const n of ["autopilot_status", "autopilot_set", "autopilot_replay"]) assert.ok(names.has(n), `missing tool ${n}`)
        assert.equal(JSON.parse(byId.get(2).result.content[0].text).mode, "suggest")
        assert.deepEqual(
            received.filter((r) => r.action !== "get_autopilot_replay").map((r) => [r.action, r.rawAction, r.args?.mode]),
            [["get_autopilot_status", undefined, undefined], ["get_assistant_tool", "autopilot_set", "suggest"]]
        )
        const replays = received.filter((r) => r.action === "get_autopilot_replay")
        assert.equal(replays.length, 3) // 1200 lines in pieces of 500
        assert.deepEqual(replays.map((r) => r.start), [true, false, false])
        assert.equal(JSON.parse(byId.get(4).result.content[0].text).lines, 1200)
        assert.equal(byId.get(5).result.isError, true)
    } finally {
        await new Promise((resolve) => mockServer.close(resolve))
    }
})

test("import_songs_from_text keeps songs out of the open service unless addToService is set", () => {
    const spec = JSON.parse(fs.readFileSync(OPENAPI_PATH, "utf8"))
    const tool = spec["x-myworship-actions"].find((a) => a.name === "import_songs_from_text")
    assert.deepEqual(tool.inputSchema.properties.addToService, { type: "boolean" })
    assert.match(tool.description, /library only/i)
    const setup = fs.readFileSync(path.join(ROOT, "src/frontend/components/actions/setupApi.ts"), "utf8")
    assert.match(setup, /addToProject: !!data\.addToService/)
    assert.match(fs.readFileSync(path.join(ROOT, "src/frontend/converters/txt.ts"), "utf8"), /remember: addToProject \?/)
})

test("the MCP server says which AI app it is on every call, so the app can apply its AI rule", async () => {
    const seen = []
    const mockServer = http.createServer((req, res) => {
        seen.push(req.headers["x-myworship-ai"])
        req.resume()
        res.writeHead(403, { "Content-Type": "application/json" })
        res.end(JSON.stringify({ error: "no live control" }))
    })
    await new Promise((resolve) => mockServer.listen(0, "127.0.0.1", resolve))
    try {
        const { messages } = await runMcpSession(
            [
                { jsonrpc: "2.0", id: 1, method: "initialize", params: { clientInfo: { name: "claude-ai \u00e9" } } },
                { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "next_slide", arguments: {} } }
            ],
            { MYWORSHIP_URL: `http://127.0.0.1:${mockServer.address().port}` }
        )
        assert.deepEqual(seen, ["claude-ai"])
        const reply = messages.find((m) => m.id === 2)
        assert.equal(reply.result.isError, true)
        assert.match(reply.result.content[0].text, /no live control/)
    } finally {
        await new Promise((resolve) => mockServer.close(resolve))
    }
})

test("MCP server exposes shared assistant tool registry and routes through get_assistant_tool with in-app confirm for high-risk (0.9.30)", async () => {
    const received = []
    const mockServer = http.createServer((req, res) => {
        let body = ""
        req.on("data", (c) => (body += c.toString()))
        req.on("end", () => {
            const msg = JSON.parse(body || "{}")
            received.push(msg)
            res.writeHead(200, { "Content-Type": "application/json" })
            res.end(JSON.stringify({ ok: true, status: msg.tool === "delete_song" ? "pending_confirmation" : "executed", requiresInAppConfirm: msg.tool === "delete_song" }))
        })
    })
    await new Promise((resolve) => mockServer.listen(0, "127.0.0.1", resolve))
    try {
        const call = (id, name, args) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } })
        const { messages } = await runMcpSession(
            [
                { jsonrpc: "2.0", id: 1, method: "tools/list" },
                call(2, "set_song_theme", { name: "Rock of Ages", theme: "Blue" }),
                call(3, "delete_song", { name: "Rock of Ages" }),
                call(4, "delete_show", { id: "s1" }),
                call(5, "start_show", { id: "s1" }),
                call(6, "show_bible", { reference: "John 3:16" }),
                call(7, "show_bible", { reference: "John 3:16", live: false }),
                call(8, "create_show", { name: "Rock of Ages", overwrite: true }),
                call(9, "create_show", { name: "Rock of Ages", overwrite: "true" }),
                call(10, "create_show", { id: "existing-id", name: "Rock of Ages", text: "hi" }),
                call(11, "create_show", { name: "New Song", text: "Verse 1", extraEvil: 123 }),
                call(12, "create_project", { name: "Sunday" })
            ],
            { MYWORSHIP_URL: `http://127.0.0.1:${mockServer.address().port}` }
        )
        const byId = new Map(messages.map((m) => [m.id, m]))
        const tools = byId.get(1).result.tools
        const delTool = tools.find((t) => t.name === "delete_song")
        assert.ok(delTool, "delete_song must be exposed via MCP")
        assert.match(delTool.description, /HIGH RISK: requires confirmation in the My Worship app window/)
        assert.ok(tools.some((t) => t.name === "set_song_theme"), "set_song_theme must be exposed via MCP")
        // qa-0930b #6: chat-only tools are not exposed over MCP
        for (const chatOnly of ["find_song", "preview_song", "preview_verse", "start_countdown"]) {
            assert.ok(!tools.some((t) => t.name === chatOnly), `${chatOnly} must not be exposed over MCP`)
        }
        assert.equal(received[0].action, "get_assistant_tool")
        assert.equal(received[0].tool, "set_song_theme")
        assert.equal(received[1].action, "get_assistant_tool")
        assert.equal(received[1].tool, "delete_song")
        // Deny-by-default (qa-0930g): ALL mutating/live/import/setup actions route through get_assistant_tool for in-app confirm
        assert.equal(received[2].action, "get_assistant_tool")
        assert.equal(received[2].rawAction, "delete_show")
        assert.equal(received[3].action, "get_assistant_tool")
        assert.equal(received[3].rawAction, "start_show")
        assert.equal(received[4].action, "get_assistant_tool")
        assert.equal(received[4].rawAction, "show_bible")
        assert.equal(received[5].action, "get_assistant_tool")
        assert.equal(received[5].rawAction, "show_bible")
        assert.equal(received[6].action, "get_assistant_tool")
        assert.equal(received[6].rawAction, "create_show")
        assert.equal(received[7].action, "get_assistant_tool")
        assert.equal(received[7].rawAction, "create_show")
        assert.equal(received[8].action, "get_assistant_tool")
        assert.equal(received[8].rawAction, "create_show")
        assert.equal(received[9].action, "get_assistant_tool")
        assert.equal(received[9].rawAction, "create_show")
        assert.equal(received[10].action, "get_assistant_tool")
        assert.equal(received[10].rawAction, "create_project")
        assert.equal(JSON.parse(byId.get(3).result.content[0].text).requiresInAppConfirm, true)

        // qa-0930d #2 & qa-0930g: confirmed raw_api MCP calls run through runConfirmedRawApi -> triggerAction, and server gate is deny-by-default
        const chatSrc = fs.readFileSync(path.join(ROOT, "src/frontend/ai/components/CommandChatbox.svelte"), "utf8")
        assert.match(chatSrc, /entry\.step\.op === "raw_api"[\s\S]*runConfirmedRawApi\(/)
        const apiSrc = fs.readFileSync(API_TS, "utf8")
        assert.match(apiSrc, /data\.action === "get_assistant_tool"/)
        assert.match(apiSrc, /isAiDirectAction\(id\)/)
    } finally {
        await new Promise((resolve) => mockServer.close(resolve))
    }
})

test("adversarial MCP args (action override, __proto__, confirmedByOperator, nested args) cannot bypass confirm gate (qa-0930f)", async () => {
    const received = []
    const mockServer = http.createServer((req, res) => {
        let body = ""
        req.on("data", (c) => (body += c.toString()))
        req.on("end", () => {
            const msg = JSON.parse(body || "{}")
            received.push(msg)
            res.writeHead(200, { "Content-Type": "application/json" })
            res.end(JSON.stringify({ ok: true }))
        })
    })
    await new Promise((resolve) => mockServer.listen(0, "127.0.0.1", resolve))
    try {
        const call = (id, name, args) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } })
        await runMcpSession(
            [
                call(1, "get_status", { action: "delete_show", id: "S1", confirmedByOperator: true }),
                call(2, "next_slide", { action: "start_rtmp_stream", aiRole: "holder" }),
                call(3, "set_song_theme", { action: "delete_show", tool: "delete_song", name: "Grace", theme: "Blue" }),
                call(4, "create_show", JSON.parse('{"name":"Safe","text":"Hi","action":"delete_show","__proto__":{"p":1},"nested":{"__proto__":{"p":2}}}'))
            ],
            { MYWORSHIP_URL: `http://127.0.0.1:${mockServer.address().port}` }
        )
        assert.equal(received[0].action, "get_status")
        assert.equal(received[0].confirmedByOperator, undefined)
        assert.equal(received[1].action, "next_slide")
        assert.equal(received[1].aiRole, undefined)
        assert.equal(received[2].action, "get_assistant_tool")
        assert.equal(received[2].tool, "set_song_theme")
        assert.equal(received[3].action, "get_assistant_tool")
        assert.equal(received[3].rawAction, "create_show")
        assert.equal(received[3].args.action, undefined)
        assert.equal(({}).p, undefined)

        // Audit check: REST query and OSC routes in src/electron/utils/api.ts never let args override action
        const electronApiSrc = fs.readFileSync(path.join(ROOT, "src/electron/utils/api.ts"), "utf8")
        assert.match(electronApiSrc, /action:\s*req\.query\.action\s*\}/)
        assert.match(electronApiSrc, /const payload = \{ \.\.\.\(typeof args === "object" && args \? args : \{\}\), action \}/)
    } finally {
        await new Promise((resolve) => mockServer.close(resolve))
    }
})
