// Web access: this computer connects OUT to the relay and feeds each web phone into the same door as a LAN phone.
import { createHash, randomBytes, randomInt } from "crypto"
import WebSocket from "ws"
import type { ServerData } from "../types/Socket"
import type { WebPage, WebRemoteStatus } from "../types/WebRemote"
import { addWebPhone, setServerData, type WebPhone } from "./servers"

const BASE = () => (process.env.MW_WEB_RELAY || "https://myworship.jlycc.org").replace(/\/+$/, "")
const TICK_MS = 2000
const PING_MS = 20000
const RETRY_MS = 3000
const MAX_BYTES = 8 * 1024 * 1024

// only what the page itself sends (tests keep this in step with the pages); video frames are left out on purpose
const api = (names: string) => names.split(" ").map((name) => `API:${name}`)
export const ALLOWED: { [page in WebPage]: Set<string> } = {
    remote: new Set([
        ..."PASSWORD ACCESS SHOW ACTIVE_SHOW SEARCH_SHOWS SEARCH_SCRIPTURE GET_SCRIPTURE GET_TEMPLATES GET_OVERLAYS GET_FUNCTIONS GET_AUDIO_MIXER".split(" "),
        ...api(
            "add_group add_to_project audio_seekto change_layout change_variable change_volume clear_all clear_audio clear_background clear_drawing clear_overlay clear_overlays clear_slide create_project create_show delete_project get_cleared get_groups get_media_loop_state get_output get_pdf_thumbnails get_plain_text get_playing_audio_data get_playing_audio_time get_playing_video_duration get_playing_video_state get_playing_video_time get_playlists get_thumbnail id_pause_timer id_select_overlay id_start_timer id_stop_timer index_select_slide mute next_slide pause_audio play_audio play_media previous_slide rearrange_groups remove_project_item rename_project run_action scripture_next scripture_previous set_plain_text set_template start_scripture stop_audio toggle_media_loop toggle_media_mute toggle_playing_media video_seekto"
        )
    ]),
    // the door in serverAuth.ts narrows this further
    controller: new Set(["PIN", "GET_OUTPUT_ID", "ACTION"]),
    // the stage web link has no PIN, so it only views: no CHAT_SEND, no RUN_ACTION (buttons)
    stage: new Set(["LAYOUTS", "LAYOUT", "REQUEST_PROGRESS", "SHOW_DATA", ...api("get_dynamic_value get_thumbnail")]),
    // Team chat phone page: gated by teamChatGate.ts in servers.ts (chat-only; slide control only by operator grant)
    team: new Set(["TEAM_JOIN", "TEAM_MSG", "TEAM_SLIDE"])
}

interface Phone extends WebPhone {
    receive: (event: string, data: unknown) => void
    gone: () => void
}
interface Link {
    secret: string
    pin: string
    hostKey: string
    room: string
    ws: WebSocket | null
    connected: boolean
    error: string
    phones: Map<number, Phone>
    timers: NodeJS.Timeout[]
    retry?: NodeJS.Timeout
}

const links: { [page in WebPage]?: Link } = {}
let count = 0

const random = (bytes: number) => randomBytes(bytes).toString("base64url")
const roomOf = (hostKey: string) => createHash("sha256").update(hostKey).digest("base64url").slice(0, 22)

export function webRemote({ id, on, data }: { id: WebPage; on?: boolean; data?: ServerData }): WebRemoteStatus {
    if (ALLOWED[id] && on === false) stop(id)
    if (ALLOWED[id] && on === true && !links[id]) start(id, data || {})

    const link = links[id]
    if (!link) return { on: false, connected: false, url: "", pin: "", phones: 0, error: "" }
    const url = `${BASE()}/remote/${id}#${link.room}.${link.secret}`
    return { on: true, connected: link.connected, url, pin: link.pin, phones: link.phones.size, error: link.error }
}

export function stopWebRemote() {
    ;(Object.keys(links) as WebPage[]).forEach(stop)
}

// a new room, secret and PIN every time (team reuses its freshly generated 6-digit session code; stage has no PIN: the secret in the link is the key)
function start(page: WebPage, data: ServerData) {
    if (page !== "team") setServerData(page, data)
    const hostKey = random(32)
    const link: Link = { hostKey, room: roomOf(hostKey), secret: random(18), pin: page === "stage" ? "" : String(randomInt(1000000)).padStart(6, "0"), ws: null, connected: false, error: "", phones: new Map(), timers: [] }
    if (page === "team" && typeof (data as any)?.pin === "string" && /^\d{6}$/.test((data as any).pin)) link.pin = (data as any).pin
    links[page] = link

    link.timers.push(setInterval(() => link.phones.forEach((phone) => phone.emit("TICK", Date.now())), TICK_MS))
    connect(page, link)
}

function stop(page: WebPage) {
    const link = links[page]
    if (!link) return
    delete links[page]

    link.timers.forEach(clearInterval)
    clearTimeout(link.retry)
    send(link, { t: "end" })
    dropPhones(link)
    link.ws?.close()
}

function send(link: Link, msg: unknown) {
    // nothing is kept for later: with no connection the message is gone
    if (link.ws?.readyState !== WebSocket.OPEN) return
    const text = JSON.stringify(msg)
    if (Buffer.byteLength(text) <= MAX_BYTES) link.ws.send(text)
}

function dropPhones(link: Link) {
    link.phones.forEach((phone) => phone.gone())
    link.phones.clear()
}

function connect(page: WebPage, link: Link) {
    const ws = new WebSocket(`${BASE().replace(/^http/, "ws")}/remote/ws/${link.room}`, { headers: { "x-host-key": link.hostKey }, handshakeTimeout: 10000, maxPayload: 256 * 1024 })
    link.ws = ws

    let alive = true
    const ping = setInterval(() => {
        if (ws.readyState !== WebSocket.OPEN) return
        if (!alive) return ws.terminate()
        alive = false
        ws.ping()
    }, PING_MS)

    ws.on("pong", () => (alive = true))
    ws.on("open", () => {
        link.connected = true
        link.error = ""
        send(link, { t: "open", secret: link.secret, pin: link.pin })
    })
    ws.on("message", (raw) => {
        if (links[page] !== link) return
        let msg: any
        try {
            msg = JSON.parse(String(raw))
        } catch {
            return
        }

        if (msg.t === "join") join(page, link, msg.id, String(msg.ua || ""))
        else if (msg.t === "e") link.phones.get(msg.id)?.receive(msg.e, msg.d)
        else if (msg.t === "leave") {
            link.phones.get(msg.id)?.gone()
            link.phones.delete(msg.id)
        } else if (msg.t === "dead") link.error = "Too many wrong PINs. Turn web access off and on."
    })
    ws.on("error", (err) => (link.error = `Cannot reach the web relay (${err.message}).`))
    ws.on("close", () => {
        clearInterval(ping)
        if (link.ws !== ws) return
        link.connected = false
        dropPhones(link)
        if (links[page] === link) link.retry = setTimeout(() => connect(page, link), RETRY_MS)
    })
}

function join(page: WebPage, link: Link, phoneId: number, ua: string) {
    const handlers: { [event: string]: (data?: any) => void } = {}
    let open = true

    const serverId = page.toUpperCase() as "REMOTE" | "STAGE" | "CONTROLLER" | "TEAM"
    const phone: Phone = {
        id: `web-${page}-${++count}`,
        // per-phone bucket for team (relay already enforces room PIN lockout so one phone cannot lock all web phones); shared bucket for remote/controller
        handshake: { address: page === "team" ? `web-${phoneId}` : "web", headers: { "user-agent": ua } },
        rooms: new Set(),
        emit: (event: string, data: any) => {
            if (open && data?.channel !== "STREAM") send(link, { t: "e", id: phoneId, e: event, d: data })
        },
        join: (room: string) => void phone.rooms.add(room),
        on: (event: string, run: (data?: any) => void) => void (handlers[event] = run),
        disconnect: () => {
            send(link, { t: "kick", id: phoneId })
            link.phones.delete(phoneId)
            phone.gone()
        },
        receive: (event: string, data: any) => {
            if (event === serverId && ALLOWED[page].has(String(data?.channel))) handlers[event]?.(data)
        },
        gone: () => {
            if (!open) return
            open = false
            handlers.disconnect?.()
        }
    }

    link.phones.set(phoneId, phone)
    if (!addWebPhone(serverId, phone)) phone.disconnect()
}
