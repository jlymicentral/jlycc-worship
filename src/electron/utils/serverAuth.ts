// The door of the phone/tablet pages, checked in the main process: password or PIN, lockout, stale taps

export const STALE_MS = 6000
const MAX_TRIES = 5
const LOCK_MS = 60000

export type GateSocket = { ip: string; authed: boolean }
export type GateResult = { forward: boolean; reply?: { channel: string; data?: unknown } }
type GatedServer = "REMOTE" | "CONTROLLER"

const PREACHER_ACTIONS = ["next", "previous", "clear"]
const refuse = (key: string): GateResult => ({ forward: false, reply: { channel: "ERROR", data: { key } } })

export function secretOf(id: string, data: any): string {
    if (id === "REMOTE") return String(data?.password || "")
    if (id === "CONTROLLER") return String(data?.pin || "")
    return ""
}

export function createGate(now = Date.now) {
    const fails: { [ip: string]: { count: number; until: number } } = {}

    // "" when right, else why not
    function attempt(key: string, given: unknown, secret: string) {
        const entry = (fails[key] ||= { count: 0, until: 0 })
        if (entry.until > now()) return "locked"
        if (given === secret) {
            delete fails[key]
            return ""
        }
        if (++entry.count >= MAX_TRIES) Object.assign(entry, { count: 0, until: now() + LOCK_MS })
        return "wrongPass"
    }

    // late messages are taps the network held back; the app must never replay them
    const fresh = (seen: unknown) => typeof seen === "number" && seen <= now() && now() - seen <= STALE_MS

    return function gate(id: GatedServer, msg: any, socket: GateSocket, secret: string): GateResult {
        const channel = String(msg?.channel || "")
        const login = id === "CONTROLLER" ? "PIN" : "ACCESS"

        if (channel === login) {
            // the preacher page never opens without a PIN
            if (!secret) {
                if (id === "CONTROLLER") return refuse("noPin")
                socket.authed = true
                return { forward: true }
            }

            const failed = attempt(`${id}|${socket.ip}`, msg.data, secret)
            if (failed) return refuse(failed)

            socket.authed = true
            return id === "CONTROLLER" ? { forward: false, reply: { channel: "PIN_OK" } } : { forward: true }
        }

        // the remote asks whether a password is needed
        if (id === "REMOTE" && channel === "PASSWORD") {
            if (!secret) socket.authed = true
            return { forward: true }
        }

        if (!socket.authed && (id === "CONTROLLER" || secret)) return { forward: false }

        if (id === "CONTROLLER") {
            if (channel === "GET_OUTPUT_ID") return { forward: true }
            return { forward: channel === "ACTION" && PREACHER_ACTIONS.includes(msg.data?.id) && fresh(msg.seen) }
        }
        return { forward: fresh(msg.seen) }
    }
}
