// Phone/tablet side of the link to the computer: know when it is gone, and never queue a tap for later

export const TICK_LOST_MS = 5000

export function watchLink(socket: any, onChange: (online: boolean) => void) {
    let seen = 0
    let heardAt = 0
    let online = false

    const set = (value: boolean) => {
        if (value === online) return
        online = value
        onChange(value)
    }
    const heard = () => Date.now() - heardAt <= TICK_LOST_MS

    socket.on("TICK", (time: number) => {
        seen = time
        heardAt = Date.now()
        set(true)
    })
    socket.on("disconnect", () => {
        heardAt = 0
        set(false)
    })
    setInterval(() => set(heard()), 1000)

    return {
        // false: not sent, and not kept for later (socket.io would buffer it)
        send(event: string, message: { channel: string; [key: string]: unknown }) {
            const login = ["PIN", "PASSWORD", "ACCESS"].includes(message.channel)
            if (!socket.connected || (!login && !heard())) return false

            socket.emit(event, { ...message, seen })
            return true
        }
    }
}
