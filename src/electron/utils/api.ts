import crypto from "crypto"
import express from "express"
import fs from "fs"
import http from "http"
import OSC from "osc-js"
import path from "path"
import "./oscPatch"
import { Server, type Socket } from "socket.io"
import { uid } from "uid"
import type { ChatMessage, ChatResponse } from "../../types/Chat"
import { ToMain } from "../../types/IPC/ToMain"
import { requestToMain, sendToMain } from "../IPC/main"
import { aiApps, aiName } from "./aiApps"
import { waitUntilValueIsDefined } from "./helpers"

const app = express()
const servers: { [key: string]: http.Server | OSC } = {}
const DEFAULT_PORTS = { WebSocket: 5505, REST: 5506 }

// AUTH

let apiPassword = ""
const setApiPassword = (password?: string) => (apiPassword = (password || "").trim())

export function timingSafeTokenEqual(provided: string | undefined, expected: string): boolean {
    if (!expected) return true
    if (typeof provided !== "string" || !provided) return false
    const a = crypto.createHash("sha256").update(provided).digest()
    const b = crypto.createHash("sha256").update(expected).digest()
    return crypto.timingSafeEqual(a, b)
}

export function createAuthRateLimiter({ maxAttempts = 10, windowMs = 60_000, lockoutMs = 60_000 } = {}) {
    const entries = new Map<string, { count: number; windowStart: number; lockedUntil: number }>()

    function check(ip: string, now = Date.now()): { allowed: boolean; retryAfterMs: number } {
        const entry = entries.get(ip)
        if (!entry) return { allowed: true, retryAfterMs: 0 }
        if (entry.lockedUntil > now) return { allowed: false, retryAfterMs: entry.lockedUntil - now }
        if (now - entry.windowStart > windowMs) entries.delete(ip)
        return { allowed: true, retryAfterMs: 0 }
    }

    function fail(ip: string, now = Date.now()): void {
        const entry = entries.get(ip)
        if (!entry || now - entry.windowStart > windowMs) {
            entries.set(ip, { count: 1, windowStart: now, lockedUntil: 0 })
            return
        }
        entry.count += 1
        if (entry.count >= maxAttempts) {
            entry.lockedUntil = now + lockoutMs
            entry.count = 0
            entry.windowStart = now
        }
    }

    function reset(ip: string): void {
        entries.delete(ip)
    }

    return { check, fail, reset }
}

const authLimiter = createAuthRateLimiter()

const BLOCKED_ACTION_RE = /(^|_)(fs|exec|shell|eval|spawn|read_file|write_file|delete_file|unlink|rmdir)(_|$)/i
const WIN_ABS_OR_UNC_RE = /^([a-zA-Z]:[\\/]|\\\\|\/\/)/
export function isBlockedAction(data: any): boolean {
    const action = data?.action
    if (typeof action !== "string" || !/^[a-z0-9_]+$/i.test(action)) return true
    if (BLOCKED_ACTION_RE.test(action)) return true
    if (typeof data?.path === "string" && data.path.length > 0) {
        const rawPath = data.path.trim()
        if (rawPath.includes("\0")) return true
        if (rawPath.split(/[\\/]/).includes("..")) return true
        if (path.isAbsolute(rawPath) || WIN_ABS_OR_UNC_RE.test(rawPath)) return true
    }
    return false
}

function resolveOpenApiPath(): string {
    const candidates = [path.resolve(__dirname, "../../public/openapi.json"), path.resolve(__dirname, "../../../public/openapi.json"), path.join(process.resourcesPath || "", "mcp", "openapi.json")]
    return candidates.find((p) => p && fs.existsSync(p)) || ""
}

function getAuthToken(...sources: any[]): string | undefined {
    for (const src of sources) {
        if (!src) continue
        if (typeof src === "string") {
            if (src.toLowerCase().startsWith("bearer ")) return src.slice(7).trim()
            if (timingSafeTokenEqual(src, apiPassword)) return src
        } else if (Array.isArray(src)) {
            const found = src.find((v) => typeof v === "string" && (timingSafeTokenEqual(v, apiPassword) || v.toLowerCase().startsWith("bearer ")))
            if (found) return found.toLowerCase().startsWith("bearer ") ? found.slice(7).trim() : found
        } else if (typeof src === "object") {
            const token = src.auth || src.password || src.token || src.key || src.apiKey || src.authKey || src.authorization || src["x-api-key"]
            if (token)
                return String(token)
                    .replace(/^bearer\s+/i, "")
                    .trim()
        }
    }

    return undefined
}

const checkAuth = (token?: string) => timingSafeTokenEqual(token, apiPassword)

// WebSocket on 5505, REST on +1 (5506). Binds to 127.0.0.1 by default.
export function startWebSocketAndRest(options?: { port?: number; password?: string; allowLan?: boolean }) {
    stopApiListener()
    setApiPassword(options?.password)

    const allowLan = options?.allowLan === true
    if (allowLan && !apiPassword) {
        console.error("API: Refusing to bind to LAN (0.0.0.0) without a password.")
        return { ok: false, error: "Password is required when Allow LAN is enabled." }
    }

    const bindHost = allowLan ? "0.0.0.0" : "127.0.0.1"
    startRestListener(options?.port ? options.port + 1 : DEFAULT_PORTS.REST, bindHost)
    startWebSocket(options?.port || DEFAULT_PORTS.WebSocket, bindHost)
    startOSC(options?.port || DEFAULT_PORTS.WebSocket, bindHost)
    return { ok: true, host: bindHost }
}

// WEBSOCKET

let ioServer: Server | null = null
function startWebSocket(PORT: number, bindHost = "127.0.0.1") {
    // Dedicated http.Server so REST endpoints (/openapi.json, POST /) are not exposed on the WS port.
    const server = (servers.WebSocket = http.createServer((_req, res) => {
        res.writeHead(404)
        res.end()
    }))

    if (!PORT) PORT = DEFAULT_PORTS.WebSocket
    server.listen(PORT, bindHost, () => {
        console.info(`WebSocket: Starting server at ${bindHost}:${PORT.toString()}`)
    })

    server.once("error", (err) => {
        if ((err as any).code === "EADDRINUSE") server.close()
    })

    ioServer = new Server(server, { cors: { origin: false } })
    ioServer.on("connection", connected)
}

const AUTH_ROOM = "authenticated"

function connected(socket: Socket) {
    log("Client connected.")
    sendToMain(ToMain.WEBSOCKET, "connected")

    if (checkAuth(getAuthToken(socket.handshake.auth, socket.handshake.headers?.authorization, socket.handshake.headers, socket.handshake.query))) {
        socket.join(AUTH_ROOM)
    }

    socket.on("data", async (data: string | any) => {
        let parsedData
        try {
            parsedData = data && typeof data === "string" ? JSON.parse(data) : data || {}
        } catch (err) {
            console.error("Could not parse socket data\n", err)
            return
        }

        const clientIp = socket.handshake.address || socket.id || "ws-unknown"
        const limit = authLimiter.check(clientIp)
        if (!limit.allowed) {
            log("Too many failed authentication attempts (429)", true)
            safeEmit("data", { status: 429, error: "Too many failed authentication attempts" })
            return
        }

        if (!checkAuth(getAuthToken(socket.handshake.auth, socket.handshake.headers?.authorization, socket.handshake.headers, parsedData))) {
            authLimiter.fail(clientIp)
            log("Unauthorized request (401)", true)
            safeEmit("data", { status: 401, error: "Unauthorized" })
            return
        }
        authLimiter.reset(clientIp)

        socket.join(AUTH_ROOM)

        const ai = aiName(socket.handshake.headers, socket.handshake.auth, parsedData)
        if (parsedData.isVariable) {
            const access = ai === null ? "" : aiApps.check(ai, "get_dynamic_value")
            if (typeof access !== "string") return safeEmit("data", { status: 403, error: access.refused })
            await sendVariables(Array.isArray(parsedData.keys) ? parsedData.keys : [])
            return
        }

        if (isBlockedAction(parsedData)) {
            log("Invalid or disallowed action (400)", true)
            safeEmit("data", { status: 400, error: "Invalid or disallowed action" })
            return
        }

        const returnData = await receivedData(parsedData, log, ai, socket.id)
        if (!returnData) return

        safeEmit("data", returnData)
    })

    socket.on("disconnect", () => {
        log("Client disconnected.")
    })

    // Coalesce concurrent variable requests per client so a backlog doesn't flood the main window
    let pendingVariableKeys: Set<string> | null = null
    async function sendVariables(keys: string[]) {
        if (pendingVariableKeys) {
            keys.forEach((k) => pendingVariableKeys!.add(k))
            return
        }

        pendingVariableKeys = new Set()
        try {
            let nextKeys: string[] | null = keys
            while (nextKeys && socket.connected) {
                const values = (await requestToMain(ToMain.GET_DYNAMIC_VALUES, nextKeys)) || {}
                safeEmit("data", { isVariable: true, values })

                nextKeys = pendingVariableKeys.size ? [...pendingVariableKeys] : null
                pendingVariableKeys.clear()
            }
        } finally {
            pendingVariableKeys = null
        }
    }

    function safeEmit(event: string, payload: any) {
        try {
            if (socket && (socket as any).connected !== false) socket.emit(event, payload)
        } catch (err) {
            console.error(`Error emitting ${event} to socket:`, err)
        }
    }

    function log(msg: string, isError = false) {
        console.info(`WebSocket: ${msg}`)
        if (isError) safeEmit("error", msg)
    }
}

// REST

let restHandlersInitialized = false
function startRestListener(PORT: number, bindHost = "127.0.0.1") {
    const server = (servers.REST = app.listen(PORT, bindHost, () => {
        console.info(`REST: Listening for data at ${bindHost}:${PORT.toString()}`)
    }))

    server.once("error", (err: any) => {
        if (err.code === "EADDRINUSE") server.close()
    })

    if (restHandlersInitialized) return
    restHandlersInitialized = true

    app.use(express.json({ limit: "1mb" }))
    // CORS intentionally disabled by default.

    app.get("/openapi.json", (_req, res) => {
        const specPath = resolveOpenApiPath()
        if (!specPath) {
            res.status(404).json({ status: 404, error: "OpenAPI spec not found" })
            return
        }
        res.setHeader("Content-Type", "application/json; charset=utf-8")
        res.sendFile(specPath)
    })

    app.all("/", async (req, res) => {
        const clientIp = req.socket?.remoteAddress || req.ip || "unknown"
        const limit = authLimiter.check(clientIp)
        if (!limit.allowed) {
            res.status(429).json({ status: 429, error: "Too many failed authentication attempts" })
            return
        }

        if (!checkAuth(getAuthToken(req.headers.authorization, req.headers["x-api-key"]))) {
            authLimiter.fail(clientIp)
            res.status(401).json({ status: 401, error: "Unauthorized" })
            return
        }
        authLimiter.reset(clientIp)

        // {action: ACTION_ID, ...{}}
        let data = req.body || {}
        // ?action=ACTION_ID&data={}
        if (!data.action && req.query.action) {
            try {
                const parsed = JSON.parse((req.query.data || "{}") as string)
                data = { ...(parsed && typeof parsed === "object" ? parsed : {}), action: req.query.action }
            } catch (err) {
                data = { action: req.query.action }
            }
        }

        if (isBlockedAction(data)) {
            res.status(400).json({ status: 400, error: "Invalid or disallowed action" })
            return
        }

        const returnData = await receivedData(data, (msg: string) => console.info(`REST: ${msg}`), aiName(req.headers, data))
        // 204 No Content if action returns empty data or does not exist
        if (!returnData) {
            res.status(204).send()
            return
        }

        res.status(returnData.refused ? 403 : 200).json(returnData)
    })
}

// Open Sound Control

function startOSC(PORT: number, bindHost = "127.0.0.1") {
    // const osc = new OSC({ plugin: new OSC.WebsocketServerPlugin() }) // ws://ip:port
    const osc = (servers.OSC = new OSC({ plugin: new OSC.DatagramPlugin() })) // UDP

    const onOscMessage = async (msg: OSC.Message) => {
        const clientKey = "osc"
        const limit = authLimiter.check(clientKey)
        if (!limit.allowed) {
            osc.send(new OSC.Message(msg.address, JSON.stringify({ status: 429, error: "Too many failed authentication attempts" })))
            return
        }

        let args: any = {}
        try {
            const data = msg.args[0]
            args = data && typeof data === "string" ? JSON.parse(data) : data || {}
        } catch (err) {
            console.error("OSC: Could not parse JSON!\n", err)
        }

        if (!checkAuth(getAuthToken(args, msg.args))) {
            authLimiter.fail(clientKey)
            osc.send(new OSC.Message(msg.address, JSON.stringify({ status: 401, error: "Unauthorized" })))
            return
        }
        authLimiter.reset(clientKey)

        const action = msg.address.replace(/^\/(myworship|freeshow)/, "").replace(/^\//, "")
        const payload = { ...(typeof args === "object" && args ? args : {}), action }
        if (isBlockedAction(payload)) {
            osc.send(new OSC.Message(msg.address, JSON.stringify({ status: 400, error: "Invalid or disallowed action" })))
            return
        }

        const returnData = await receivedData(payload, (a: string) => console.info(`OSC: ${a}`), aiName({}, payload))
        if (!returnData) return

        // osc-js only takes plain values (a refusal is an object)
        const message = new OSC.Message(msg.address, typeof returnData === "object" ? JSON.stringify(returnData) : returnData)
        osc.send(message)
    }
    osc.on("/myworship/*", onOscMessage)
    osc.on("/freeshow/*", onOscMessage) // address used by existing controller setups

    osc.on("open", () => {
        console.info(`OSC: Listening for data at port ${PORT.toString()}`)
    })
    osc.on("error", (err: any) => {
        console.info(`OSC: Error. ${JSON.stringify(err)}`)
    })

    osc.open({ port: PORT, host: bindHost })
}

// let OSC_SENDER: null | OSC = null // must work with different ip:port
export function emitOSC(msg: { signal: any; data: string }) {
    if (typeof msg.data !== "string") return

    const port: number = msg.signal?.port || 8080
    const host: string = msg.signal?.host || "0.0.0.0"

    // @ts-ignore
    const OSC_SENDER = new OSC({ plugin: new OSC.DatagramPlugin({ send: { host, port } }) })

    OSC_SENDER.on("open", sendMessage)
    // set local host/port to 0.0.0.0:0 to allow sending to LAN devices
    OSC_SENDER.open({ host: "0.0.0.0", port: 0 })

    // const IS_OPEN = 1
    // if (OSC_SENDER?.status() === IS_OPEN) {
    //     sendMessage()
    // }

    OSC_SENDER.on("error", (err: any) => {
        console.error("OSC EMIT ERROR:", err)
        OSC_SENDER.close()
    })

    function sendMessage() {
        if (!OSC_SENDER) return

        const data = msg.data.split(" ")
        const address = data.shift() || ""
        const message = new OSC.Message(address, ...data.map(convertToType))
        console.info(`Emitting OSC at ${host}:${String(port)}:`, message.address)

        OSC_SENDER.send(message)
        // ensure message is sent
        setTimeout(() => {
            try {
                OSC_SENDER.close()
            } catch (err) {
                // already closed
            }
        }, 100)
    }
}

function convertToType(value: string) {
    if (value === "true") return true
    if (value === "false") return false
    if (value === "") return value
    const num = Number(value)
    if (!isNaN(num)) return num
    return value
}

// DATA

async function receivedData(data: any = {}, log: (...msg: any[]) => void, ai: string | null = null, socketId?: string): Promise<any> {
    if (!data?.action) return log("Received message from client, but missing 'action' key.", true)
    log(`Received action ${String(data.action)}`)

    // only the app itself may say what an AI is allowed to do or whether an operator confirmed it
    delete data.aiClient
    delete data.aiRole
    delete data.confirmedByOperator
    delete data.returnId
    delete data.__proto__
    delete data.constructor
    delete data.prototype
    if (ai !== null) {
        const access = aiApps.check(ai, data.action)
        if (typeof access !== "string") return { status: 403, error: access.refused, refused: true }
        data.aiRole = access
    }

    if (data.action === "send_chat_message") return handleChatMessage(data, socketId)

    const get = data.action.startsWith("get_")
    if (get) data.returnId = uid(5)

    sendToMain(ToMain.API_TRIGGER2, data)

    if (!data.returnId) return

    const returnData = await waitUntilValueIsDefined(() => returnDataObj[data.returnId], 50, 10000)
    delete returnDataObj[data.returnId]
    log(`Sending data ${String(data.action)}`)
    return returnData
}

const returnDataObj: { [key: string]: any } = {}
export function apiReturnData(data: any) {
    const id = data.returnId
    if (!id) return

    delete data.returnId
    returnDataObj[id] = data
}

// CHAT

const pendingChatResponses: { [messageId: string]: any } = {}
const waitingChatResponses = new Set<string>()
async function handleChatMessage(data: any, socketId?: string) {
    const messageId = data.id || uid(8)
    data.id = messageId
    if (socketId) data.socketId = socketId

    const shouldWait = !socketId && !data.callbackUrl && Array.isArray(data.options) && data.options.length > 0
    if (shouldWait) waitingChatResponses.add(messageId)
    sendToMain(ToMain.API_TRIGGER2, data)

    if (!shouldWait) return { id: messageId, status: "received" }

    const response = await waitUntilValueIsDefined(() => pendingChatResponses[messageId], 100, 60000)
    waitingChatResponses.delete(messageId)
    delete pendingChatResponses[messageId]
    return response || { messageId, status: "timeout" }
}

export async function emitChatResponse(payload: ChatResponse) {
    if (!payload?.messageId) return

    const { callbackUrl, socketId: _socketId, ...responseData } = payload

    if (waitingChatResponses.has(payload.messageId)) {
        pendingChatResponses[payload.messageId] = responseData
    }

    if (ioServer) {
        try {
            ioServer.to(AUTH_ROOM).emit("chat_response", responseData)
        } catch (err) {
            console.error("WebSocket: Error emitting chat_response:", err)
        }
    }

    if (callbackUrl && /^https?:\/\//i.test(callbackUrl)) {
        try {
            await fetch(callbackUrl, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(responseData)
            })
        } catch (err) {
            console.error(`REST: Error sending chat response to ${callbackUrl}:`, err)
        }
    }
}

export function emitChatMessage(message: Pick<ChatMessage, "id" | "sender" | "direction" | "text" | "timestamp" | "metadata">) {
    if (!ioServer) return

    try {
        ioServer.to(AUTH_ROOM).emit("chat_message", message)
    } catch (err) {
        console.error("WebSocket: Error emitting chat_message:", err)
    }
}

// CLOSE

export function stopApiListener(specificId = "") {
    if (specificId) {
        if (specificId === "WebSocket") closeIoServer()
        stop(specificId)
    } else {
        closeIoServer()
        Object.keys(servers).forEach(stop)
    }

    function stop(id: string) {
        console.info(`${id}: Stopping server.`)

        try {
            if (servers[id]) {
                servers[id].close()
                delete servers[id]
            }
        } catch (err) {
            console.error(`${id}: Error closing server:`, err)
        }
    }

    function closeIoServer() {
        if (!ioServer) return

        try {
            ioServer.close()
        } catch {}
        ioServer = null
    }
}
