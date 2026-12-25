import { get } from "svelte/store"
import { Main } from "../../types/IPC/Main"
import { sendMain } from "../IPC/main"
import { disabledServers, maxConnections, ports, serverData } from "../stores"

let timer: ReturnType<typeof setTimeout> | null = null

// debounced: the Views popup and the open Settings tab can both ask after one switch, and two starts at once fight for the ports
export function restartServers() {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => sendMain(Main.START, { ports: get(ports), max: get(maxConnections), disabled: get(disabledServers), data: get(serverData) }), 100)
}
