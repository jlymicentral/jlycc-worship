import { ipcMain, type IpcMainEvent } from "electron"
import type { Response } from "express"
import express from "express"
import http from "http"
import { join } from "path"
import { Server, type Socket } from "socket.io"
import type { Main, MainSendPayloads } from "../types/IPC/Main"
import type { Message, ServerData } from "../types/Socket"
import { getNowPlayingMediaPath } from "./audio/nowPlaying"
import { publishPort, unpublishPorts } from "./data/bonjour"
import { toApp } from "./index"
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

export function addWebPhone(id: ServerName, phone: WebPhone) {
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
    return stopListening()
}

function stopListening() {
    unpublishPorts()

    const serverList = Object.keys(servers) as ServerName[]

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
