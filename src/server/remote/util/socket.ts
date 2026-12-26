import { openSocket } from "../../common/util/openSocket"
import { watchLink } from "../../common/util/link"
import { _get, _set, _update, online } from "./stores"
import { receiver, ReceiverKey } from "./receiver"

const socket = openSocket()
const link = watchLink(socket, (value) => online.set(value))
let id: string = ""

export function initSocket() {
    // signed out by the computer (new password, or the connection was restarted)
    socket.on("disconnect", (reason) => {
        if (reason !== "io server disconnect" || !_get("isConnected")) return

        _set("isConnected", false)
        setTimeout(() => socket.connect(), 1500)
    })

    socket.on("connect", () => {
        id = socket.id || ""
        console.log("Connected with id:", id)

        // try accessing with saved password
        const SAVED_PASSWORD = localStorage.password
        if (SAVED_PASSWORD) {
            _update("password", "remember", true)
            _update("password", "stored", SAVED_PASSWORD)
            send("ACCESS", SAVED_PASSWORD)
            return
        }

        // check if there is a password!
        send("PASSWORD")
    })

    socket.on("REMOTE", (msg) => {
        let key = msg.channel as ReceiverKey
        if (!receiver[key]) {
            if (msg.data !== null) console.log("Unhandled message:", msg)
            return
        }

        if (!_get("isConnected")) {
            const UNCONNECTED_ALLOWED_KEYS = ["PASSWORD", "ERROR", "ACCESS", "LANGUAGE", "THEME_COLORS"]
            if (!UNCONNECTED_ALLOWED_KEYS.includes(key)) return
        }

        receiver[key](msg.data)
    })
}

export const send = (channel: string, data: any = null) => link.send("REMOTE", { id, channel, data })
