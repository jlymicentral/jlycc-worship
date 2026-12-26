// Unified, persistent Team Chat share state (survives page switches, focus mode, and tab switches — fixes C3 & H1).
import { get, writable } from "svelte/store"
import type { TeamChatStatus } from "../../../types/WebRemote"
import { Main } from "../../../types/IPC/Main"
import { requestMain } from "../../IPC/main"
import { ports } from "../../stores"
import { reportFailure } from "../../ai/failureStore"
import { teamAccessActive, teamMembers } from "./chat"

export interface TeamShareState {
    open: boolean
    code: string
    localPort: number
    localIp: string
    web: TeamChatStatus["web"] | null
}

export const teamShareState = writable<TeamShareState>({
    open: false,
    code: "",
    localPort: 5514,
    localIp: "",
    web: null
})

export const liveDockTab = writable<"team" | "ai">("team")

let poll: ReturnType<typeof setInterval> | null = null
let lastReportedWebError = ""

function stopPoll() {
    if (poll) {
        clearInterval(poll)
        poll = null
    }
}

function applyStatus(st: TeamChatStatus | null | undefined) {
    if (!st) return
    const active = Boolean(st.active)
    teamShareState.update((cur) => ({
        ...cur,
        open: active,
        code: active ? st.code || cur.code : "",
        localPort: st.localPort || cur.localPort,
        web: active ? st.web || null : null
    }))
    teamMembers.set(active ? st.members || [] : [])
    teamAccessActive.set(active)

    const webErr = st.web?.error || ""
    if (active && webErr && webErr !== lastReportedWebError) {
        lastReportedWebError = webErr
        reportFailure("web_remote", "Team web chat error", webErr)
    }
    if (!active) {
        lastReportedWebError = ""
        stopPoll()
    }
}

async function ensureLocalIp() {
    const cur = get(teamShareState)
    if (cur.localIp) return cur.localIp
    const ips = (await requestMain(Main.IP)) || []
    const ip = ips.find((a: string) => a !== "localhost") || "127.0.0.1"
    teamShareState.update((s) => ({ ...s, localIp: ip }))
    return ip
}

function startPoll() {
    if (poll) return
    poll = setInterval(async () => {
        if (!get(teamShareState).open) return stopPoll()
        const s = await requestMain(Main.TEAM_CHAT, { action: "status" })
        applyStatus(s)
    }, 1500)
}

export async function syncTeamAccessStatus(): Promise<TeamChatStatus | null> {
    const st = await requestMain(Main.TEAM_CHAT, { action: "status" })
    if (st?.active) {
        await ensureLocalIp()
        applyStatus(st)
        startPoll()
    } else {
        applyStatus(st)
    }
    return st || null
}

export async function openTeamAccess(): Promise<TeamChatStatus | null> {
    liveDockTab.set("team")
    await ensureLocalIp()
    const stagePort = get(ports)?.stage || 5511
    const st = await requestMain(Main.TEAM_CHAT, { action: "start", port: stagePort + 3 })
    applyStatus(st)
    if (st?.active) startPoll()
    return st || null
}

export async function endTeamAccess(): Promise<void> {
    stopPoll()
    const st = await requestMain(Main.TEAM_CHAT, { action: "end" })
    applyStatus(st)
}

export async function toggleSlideGrant(clientId: string, allow: boolean): Promise<void> {
    const st = await requestMain(Main.TEAM_CHAT, { action: "grant", clientId, allow })
    applyStatus(st)
}
