import { randomInt } from "crypto"
import { ipcMain, type IpcMainEvent } from "electron"
import type { Response } from "express"
import express from "express"
import http from "http"
import { join } from "path"
import { Server, type Socket } from "socket.io"
import type { Main, MainSendPayloads } from "../types/IPC/Main"
import type { Message, ServerData } from "../types/Socket"
import type { TeamChatMember, TeamChatRequest, TeamChatStatus } from "../types/WebRemote"
import { getNowPlayingMediaPath } from "./audio/nowPlaying"
import { publishPort, unpublishPorts } from "./data/bonjour"
import { toApp } from "./index"
import { createTeamChatGate, TEAM_LIMITS } from "./teamChatGate"
import { doesPathExist } from "./utils/files"
import { createGate, secretOf, type GateSocket } from "./utils/serverAuth"

type ServerName = "REMOTE" | "STAGE" | "CONTROLLER" | "OUTPUT_STREAM"
interface ServerValues {
    port: number
    server: http.Server
    io: Server
    max: number
    connections: { [key: string]: { name: string } }
    data: ServerData
}

const serverPorts: { [key in ServerName]: number } = {
    REMOTE: 5510,
    STAGE: 5511,
    CONTROLLER: 5512,
    OUTPUT_STREAM: 5513
    // CAM: 5513,
}

const servers: { [key in ServerName]?: ServerValues } = {}
const ioServers: { [key in ServerName]?: Server } = {}

// STAGE clients with a visible "current output" mirror subscribe to frame pushes (renewed by heartbeat)
// declared before createServers() below, which resets it when the STAGE server instance is (re)created
const STAGE_STREAM_SUBSCRIPTION_TTL = 10000
let stageStreamSubscribers: { [socketId: string]: number } = {} // socketId: expiry time

// pages with a password or PIN only hear from the app once they are in
const AUTHED_ROOM = "authed"
const isGated = (id: ServerName) => id === "REMOTE" || id === "CONTROLLER"
const gate = createGate()
const TICK_MS = 2000

// Team Chat dedicated gated server (started only by "Share to team", stopped by "End access")
const TEAM_AUTHED_ROOM = "team_authed"
const TEAM_DEFAULT_PORT = 5514
const TEAM_MAX_CONNECTIONS = 10
const TEAM_JOIN_TIMEOUT_MS = 15_000
const teamGate = createTeamChatGate()
const teamSockets = new Map<string, Socket | WebPhone>()
const teamWebPhones = new Set<WebPhone>()
let teamServer: http.Server | null = null
let teamIo: Server | null = null
let teamExpiryTimer: ReturnType<typeof setTimeout> | null = null
let teamPort = TEAM_DEFAULT_PORT
let teamSessionCode = ""
let lastTeamChat: any[] = []

const serializeTeamMembers = (): TeamChatMember[] => teamGate.getMembers().map((m) => ({ id: m.id, name: m.name, canControlSlides: m.canControlSlides }))

function emitToTeamAuthed(msg: any) {
    if (teamIo) teamIo.to(TEAM_AUTHED_ROOM).emit("TEAM", msg)
    teamWebPhones.forEach((phone) => {
        if (phone.rooms.has(TEAM_AUTHED_ROOM)) phone.emit("TEAM", msg)
    })
}

function initializeTeamSocket(socket: Socket | WebPhone) {
    teamSockets.set(socket.id, socket)
    socket.emit("TICK", Date.now())

    // M4: Disconnect unjoined sockets so they cannot hold connection slots indefinitely
    let authed = false
    const joinTimer = setTimeout(() => {
        if (!authed) socket.disconnect()
    }, TEAM_JOIN_TIMEOUT_MS)
    joinTimer.unref?.()

    socket.on("TEAM", (msg: Message) => {
        if (!msg || typeof msg !== "object") return

        if (msg.channel === "TEAM_JOIN") {
            const bucket = socket.handshake.address || "local"
            const res = teamGate.join(socket.id, bucket, String(msg.data?.code ?? ""), String(msg.data?.name ?? ""))
            if (!res.ok) {
                socket.emit("TEAM", { channel: "TEAM_JOIN_RESULT", data: { ok: false, reason: res.reason } })
                return
            }
            authed = true
            clearTimeout(joinTimer)
            socket.join(TEAM_AUTHED_ROOM)
            socket.emit("TEAM", { channel: "TEAM_JOIN_RESULT", data: { ok: true, member: { id: res.member.id, name: res.member.name, canControlSlides: res.member.canControlSlides } } })
            socket.emit("TEAM", { channel: "CHAT", data: lastTeamChat })
            toApp("STAGE", { channel: "TEAM_MEMBERS", data: serializeTeamMembers() })
            return
        }
        if (msg.channel === "TEAM_MSG") {
            const res = teamGate.acceptMessage(socket.id, msg.data?.text)
            if (!res.ok) {
                socket.emit("TEAM", { channel: "TEAM_ERROR", data: { reason: res.reason } })
                return
            }
            toApp("STAGE", { channel: "TEAM_CHAT_IN", id: socket.id, data: { sender: res.sender, text: res.text } })
            return
        }
        if (msg.channel === "TEAM_VOICE") {
            const res = teamGate.acceptVoice(socket.id, msg.data)
            if (!res.ok) {
                socket.emit("TEAM", { channel: "TEAM_ERROR", data: { reason: res.reason } })
                return
            }
            toApp("STAGE", { channel: "TEAM_VOICE_IN", id: socket.id, data: { sender: res.sender, voice: res.voice } })
            return
        }
        if (msg.channel === "TEAM_SLIDE") {
            if (!teamGate.canRunSlideCommand(socket.id)) {
                socket.emit("TEAM", { channel: "TEAM_ERROR", data: { reason: "forbidden" } })
                return
            }
            const action = msg.data?.action === "previous" ? "previous" : msg.data?.action === "next" ? "next" : ""
            if (action) toApp("STAGE", { channel: "TEAM_SLIDE", id: socket.id, data: { action } })
        }
    })

    socket.on("disconnect", () => {
        clearTimeout(joinTimer)
        teamWebPhones.delete(socket as WebPhone)
        teamSockets.delete(socket.id)
        teamGate.leave(socket.id)
        toApp("STAGE", { channel: "TEAM_MEMBERS", data: serializeTeamMembers() })
    })
}

async function startTeamHttpServer(preferredPort?: number): Promise<number> {
    await stopTeamHttpServer()
    const app = express()
    const server = http.createServer(app)
    app.get("/", (_req, res: Response) => res.sendFile(join(__dirname, "team", "index.html")))
    app.get("/team", (_req, res: Response) => res.sendFile(join(__dirname, "team", "index.html")))
    app.use("/team", express.static(join(__dirname, "team")))
    app.use(express.static(join(__dirname, "team")))

    const io = new Server(server)
    const tick = setInterval(() => io.emit("TICK", Date.now()), TICK_MS)
    server.once("close", () => clearInterval(tick))

    io.on("connection", (socket) => {
        if (teamSockets.size >= TEAM_MAX_CONNECTIONS) {
            socket.emit("TEAM", { channel: "TEAM_ERROR", data: { reason: "overLimit" } })
            socket.disconnect()
            return
        }
        initializeTeamSocket(socket)
    })

    teamServer = server
    teamIo = io
    teamPort = preferredPort && preferredPort > 0 ? preferredPort : TEAM_DEFAULT_PORT

    await new Promise<void>((resolve) => {
        server.once("error", (err: Error) => {
            if ((err as any).code === "EADDRINUSE") console.error(`TEAM server port ${teamPort} already in use`)
            server.close()
            resolve()
        })
        server.listen(teamPort, () => {
            console.info("TEAM on: " + teamPort.toString())
            resolve()
        })
    })
    return teamPort
}

async function stopTeamHttpServer() {
    const server = teamServer
    const io = teamIo
    teamServer = null
    teamIo = null
    if (!server) return
    await new Promise<void>((resolve) => {
        if (!server.listening) return resolve()
        if (io) io.close(() => resolve())
        else server.close(() => resolve())
        server.closeAllConnections()
    })
}

// a phone on the web path (webRemote.ts): shaped like a socket.io socket, but in no socket.io server
export type WebPhone = Pick<Socket, "id"> & {
    handshake: { address: string; headers: { "user-agent"?: string } }
    rooms: Set<string>
    emit: (event: string, msg?: any) => void
    join: (room: string) => void
    on: (event: string, run: (data?: any) => void) => void
    disconnect: () => void
}
const webPhones: { [key in ServerName]: Set<WebPhone> } = { REMOTE: new Set(), STAGE: new Set(), CONTROLLER: new Set(), OUTPUT_STREAM: new Set() }

export function addWebPhone(id: ServerName | "TEAM", phone: WebPhone) {
    if (id === "TEAM") {
        if (!teamGate.isActive() || teamSockets.size >= TEAM_MAX_CONNECTIONS) return false
        teamWebPhones.add(phone)
        initializeTeamSocket(phone)
        return true
    }
    if (Object.keys(servers[id]!.connections).length >= servers[id]!.max) return false
    webPhones[id].add(phone)
    initialize(id, phone)
    return true
}

// web access also works while the LAN server is off, so it brings its own password or PIN
export function setServerData(id: "remote" | "stage" | "controller", data: ServerData) {
    servers[id.toUpperCase() as ServerName]!.data = data
}

// to one phone, to the signed in ones, or to everyone: LAN and web alike
function emitTo(id: ServerName, msg: any, to?: string, room?: string) {
    const io = ioServers[id]
    if (io) (to ? io.to(to) : room ? io.to(room) : io).emit(id, msg)
    webPhones[id].forEach((phone) => {
        if ((!to || phone.id === to) && (!room || phone.rooms.has(room))) phone.emit(id, msg)
    })
}

createServers()
function createServers() {
    const serverList = Object.keys(serverPorts) as ServerName[]
    serverList.forEach((id) => {
        createServerInstance(id)
        // the app -> client IPC bridge is registered once and always emits via the current io instance
        registerIpcBridge(id)
    })
}

// (re)create a fresh express app + http server + socket.io instance.
// a closed http.Server cannot be re-listened, so this is called again on every (re)start.
function createServerInstance(id: ServerName) {
    const app = express()
    const server = http.createServer(app)

    if (id === "STAGE") {
        // Serve NowPlaying cover image
        app.get("/nowplayingcover", (_req, res: Response) => {
            const filePath = getNowPlayingMediaPath()
            if (doesPathExist(filePath)) res.sendFile(filePath)
            else res.status(404).end()
        })

        // app.get('/show/:showId/:slideId', handleShowSlideHtmlRequest);
        // Serve media files
        // app.get('/media/:token', handleMediaRequest);
    }

    // The join import from 'path' is still needed for this part
    app.get("/", (_req, res: Response) => res.sendFile(join(__dirname, id.toLowerCase(), "index.html")))
    // The join import from 'path' is still needed for this part
    app.use(express.static(join(__dirname, id.toLowerCase())))

    const io = new Server(server)

    // the pages show "offline" without it, and send it back so late taps can be told apart
    const tick = setInterval(() => io.emit("TICK", Date.now()), TICK_MS)
    server.once("close", () => clearInterval(tick))

    servers[id] = {
        ...servers[id],
        port: serverPorts[id],
        server,
        io,
        max: servers[id]?.max ?? 10,
        connections: {}, // always start with a clean connection map
        data: servers[id]?.data ?? {}
    }
    ioServers[id] = io
    if (id === "STAGE") stageStreamSubscribers = {}

    // RECEIVE CONNECTION FROM CLIENT
    io.on("connection", (socket) => {
        if (Object.keys(servers[id]!.connections).length >= servers[id]!.max) {
            socket.emit(id, { channel: "ERROR", data: { key: "overLimit", max: servers[id]!.max } })
            socket.disconnect()
            return
        }

        initialize(id, socket)
    })
}

function registerIpcBridge(id: ServerName) {
    // SEND DATA FROM APP TO CLIENT (uses the current io instance via ioServers, so it survives server recreation)
    ipcMain.on(id, (_e: IpcMainEvent, msg: Message) => {
        if (id === "STAGE" && msg?.channel === "TEAM_CHAT_SYNC" && Array.isArray(msg.data)) {
            lastTeamChat = msg.data
            emitToTeamAuthed({ channel: "CHAT", data: msg.data })
            return
        }
        if (msg?.id) emitTo(id, msg, msg.id)
        else emitTo(id, msg, undefined, isGated(id) ? AUTHED_ROOM : undefined)
    })
}

// the newest on/off request that still has to be applied; a newer one replaces it
let wanted: MainSendPayloads[Main.SERVER_DATA] | null = null
let starting: Promise<void> | null = null

export function startServers(request: MainSendPayloads[Main.SERVER_DATA]) {
    wanted = request
    if (!starting) starting = applyWanted().finally(() => (starting = null))
    return starting
}

async function applyWanted() {
    while (wanted) {
        await stopListening()
        // read after the wait: a later switch or a stop may have replaced the request
        const request = wanted as MainSendPayloads[Main.SERVER_DATA] | null
        if (!request) return
        wanted = null
        await listen(request)
    }
}

// resolves once every enabled server listens or has failed, so the next request can close it
function listen({ ports, max, disabled, data }: MainSendPayloads[Main.SERVER_DATA]) {
    const serverList = Object.keys(servers) as ServerName[]
    return Promise.all(
        serverList.map((id) => {
            if (!servers[id] || disabled[id.toLowerCase()] !== false) return

            // recreate a fresh, listenable instance (the previous http.Server may have been closed)
            createServerInstance(id)

            servers[id]!.max = max
            if (ports[id.toLowerCase()]) servers[id]!.port = ports[id.toLowerCase()]

            servers[id]!.data = data[id.toLowerCase()] || {}

            return new Promise<void>((resolve) => {
                const { server, port } = servers[id]!
                server.once("error", (err: Error) => {
                    if ((err as any).code === "EADDRINUSE") console.error(`${id} server port ${port} already in use`)
                    server.close()
                    resolve()
                })
                server.listen(port, () => {
                    console.info(id + " on: " + port.toString())
                    publishPort(id, port)
                    resolve()
                })
            })
        })
    )
}

export function updateServerData(data: { [key: string]: ServerData }) {
    const serverList = Object.keys(servers) as ServerName[]
    serverList.forEach((id: ServerName) => {
        const before = secretOf(id, servers[id]!.data)
        servers[id]!.data = data[id.toLowerCase()] || {}
        // a new password or PIN signs everyone out
        if (secretOf(id, servers[id]!.data) !== before) {
            ioServers[id]?.disconnectSockets(true)
            webPhones[id].forEach((phone) => phone.disconnect())
        }
    })
}

export function getServerData(id: ServerName) {
    return servers[id]?.data || {}
}

export function closeServers() {
    wanted = null
    return Promise.all([stopListening(), stopTeamHttpServer()]).then(() => {})
}

function stopListening() {
    const serverList = Object.keys(servers) as ServerName[]
    unpublishPorts(serverList)

    return Promise.all(
        serverList.map(
            (id) =>
                new Promise<void>((resolve) => {
                    const entry = servers[id]
                    if (!entry?.server?.listening) return resolve()

                    entry.connections = {}
                    entry.io.close(() => resolve())
                    // close() waits for every open connection: one idle phone would hold all the servers down
                    entry.server.closeAllConnections()
                })
        )
    )
}

let responded: { [key: string]: boolean } = {}
export function toServer(id: ServerName, msg: any) {
    if (msg.channel === "STREAM") {
        // only send if responded
        if (responded[msg.data.id] === false) return
        responded[msg.data.id] = false
    }

    emitTo(id, msg, undefined, isGated(id) ? AUTHED_ROOM : undefined)
}

export function getConnections(id: ServerName) {
    return Object.keys(servers[id]?.connections || {}).length
}

async function endActiveTeamSession() {
    if (teamExpiryTimer) {
        clearTimeout(teamExpiryTimer)
        teamExpiryTimer = null
    }
    const { webRemote } = require("./webRemote") as typeof import("./webRemote")
    teamGate.endSession()
    teamSessionCode = ""
    for (const [clientId, s] of [...teamSockets.entries()]) {
        s.emit("TEAM", { channel: "TEAM_KICKED", data: { reason: "ended" } })
        s.disconnect()
        teamSockets.delete(clientId)
    }
    teamWebPhones.clear()
    await stopTeamHttpServer()
    const web = webRemote({ id: "team", on: false })
    toApp("STAGE", { channel: "TEAM_MEMBERS", data: [] })
    return web
}

export async function teamChatControl(req: TeamChatRequest): Promise<TeamChatStatus> {
    const { webRemote } = require("./webRemote") as typeof import("./webRemote")

    if (req.action === "start") {
        // H1: Always end any active session first so old members/grants/web PIN are cleanly cleared
        if (teamGate.isActive() || teamServer) await endActiveTeamSession()

        const code = req.code && /^\d{6}$/.test(req.code) ? req.code : String(randomInt(1000000)).padStart(6, "0")
        teamGate.startSession(code)
        teamSessionCode = code
        const desiredPort = req.port && req.port > 0 ? req.port : (servers.STAGE?.port || serverPorts.STAGE) + 3
        const localPort = await startTeamHttpServer(desiredPort)
        // LOW: Stop the team server automatically when the 8-hour session expires
        teamExpiryTimer = setTimeout(() => void endActiveTeamSession(), TEAM_LIMITS.sessionTtlMs)
        teamExpiryTimer.unref?.()
        const web = webRemote({ id: "team", on: true, data: { pin: code } as any })
        toApp("STAGE", { channel: "TEAM_MEMBERS", data: serializeTeamMembers() })
        return { active: true, code, localPort, members: serializeTeamMembers(), web }
    }

    if (req.action === "end") {
        const web = await endActiveTeamSession()
        return { active: false, code: "", localPort: teamPort, members: [], web }
    }

    if (req.action === "grant" && req.clientId) {
        const allow = Boolean(req.allow)
        if (teamGate.grantSlideControl(req.clientId, allow)) {
            teamSockets.get(req.clientId)?.emit("TEAM", { channel: "TEAM_PERMS", data: { canControlSlides: allow } })
            toApp("STAGE", { channel: "TEAM_MEMBERS", data: serializeTeamMembers() })
        }
    }

    if (!teamGate.isActive() && teamServer) await endActiveTeamSession()

    return {
        active: teamGate.isActive(),
        code: teamSessionCode,
        localPort: teamPort,
        members: serializeTeamMembers(),
        web: webRemote({ id: "team" })
    }
}

// Stage Stream
function updateStageStreamSubscription(socketId: string, channel: string) {
    if (channel === "STREAM_SUBSCRIBE") stageStreamSubscribers[socketId] = Date.now() + STAGE_STREAM_SUBSCRIPTION_TTL
    else if (channel === "STREAM_UNSUBSCRIBE") delete stageStreamSubscribers[socketId]
}
export function getStageStreamSubscriberIds(): string[] {
    const now = Date.now()
    for (const id in stageStreamSubscribers) if (stageStreamSubscribers[id] < now) delete stageStreamSubscribers[id]
    return Object.keys(stageStreamSubscribers)
}
// send only to subscribed sockets - text-only stage clients should never receive frame data
export function toStageStreamSubscribers(msg: any) {
    const io = ioServers.STAGE
    if (io) getStageStreamSubscriberIds().forEach((id) => io.to(id).emit("STAGE", msg))
}

// FUNCTIONS

function initialize(id: ServerName, socket: Socket | WebPhone) {
    const name: string = getOS(socket.handshake.headers["user-agent"] || "")
    toApp(id, { channel: "CONNECTION", id: socket.id, data: { name } })
    servers[id]!.connections[socket.id] = { name }

    // reset with new connection
    if (id === "OUTPUT_STREAM") responded = {}

    socket.emit("TICK", Date.now())
    const door: GateSocket = { ip: socket.handshake.address, authed: false }
    // an open remote (no password) hears everything from the start
    if (id === "REMOTE" && !secretOf(id, servers[id]!.data)) socket.join(AUTHED_ROOM)

    // SEND DATA FROM CLIENT TO APP
    socket.on(id, async (msg: Message) => {
        if (!msg || typeof msg !== "object") return

        if (isGated(id)) {
            const { forward, reply } = gate(id as "REMOTE" | "CONTROLLER", msg, door, secretOf(id, servers[id]!.data))
            if (door.authed) socket.join(AUTHED_ROOM)
            if (reply) socket.emit(id, reply)
            if (!forward) return
        }

        if (msg.channel === "STREAM_DONE") {
            responded[msg.data.id] = true
        } else {
            if (id === "STAGE") updateStageStreamSubscription(socket.id, msg.channel)
            toApp(id, { ...msg, id: socket.id })
        }
    })

    // DISCONNECT
    socket.on("disconnect", () => disconnect(id, socket))
}

function disconnect(id: ServerName, socket: Socket | WebPhone) {
    webPhones[id].delete(socket as WebPhone)
    toApp(id, { channel: "DISCONNECT", id: socket.id })
    delete servers[id]!.connections[socket.id]
    if (id === "STAGE") delete stageStreamSubscribers[socket.id]
}

// https://stackoverflow.com/a/59706252
const device: { [key: string]: RegExp } = {
    "Generic Linux": /Linux/i,
    Android: /Android/i,
    BlackBerry: /BlackBerry/i,
    Bluebird: /EF500/i,
    "Chrome OS": /CrOS/i,
    Datalogic: /DL-AXIS/i,
    Honeywell: /CT50/i,
    iPad: /iPad/i,
    iPhone: /iPhone/i,
    iPod: /iPod/i,
    macOS: /Macintosh/i,
    Windows: /IEMobile|Windows/i,
    Zebra: /TC70|TC55/i
}
export function getOS(ua: string) {
    return Object.keys(device).find((v) => ua.match(device[v])) || "Unknown"
}
