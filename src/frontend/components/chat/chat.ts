import { derived, get, writable } from "svelte/store"
import { uid } from "uid"
import { STAGE } from "../../../types/Channels"
import type { ChatMessage, ChatPayload, VoiceNote } from "../../../types/Chat"
import type { TeamChatMember } from "../../../types/WebRemote"
import { Main } from "../../../types/IPC/Main"
import { sendMain } from "../../IPC/main"
import { connections, special } from "../../stores"
import { send } from "../../utils/request"
import { autoClearMs, createAutoClear } from "./quickMessageTimer"
import { trimVoiceForSync } from "./voiceNote"

export const chatMessages = writable<ChatMessage[]>([])
export const stageChatMessages = writable<ChatMessage[]>([])
export const operatorChatMessages = derived([chatMessages, stageChatMessages], ([team, stage]) => {
    const byId = new Map<string, ChatMessage>()
    for (const m of team) byId.set(m.id, m)
    for (const m of stage) if (!byId.has(m.id)) byId.set(m.id, m)
    return [...byId.values()].sort((a, b) => a.timestamp - b.timestamp)
})
export const chatOpen = writable<boolean>(false)
export const chatToast = writable<ChatMessage | null>(null)
export const teamMembers = writable<TeamChatMember[]>([])
export const teamAccessActive = writable<boolean>(false)
// the operator message on the stage screen; chat history is kept when it is cleared
// no `id` key: the main process reads data.id as "send to this output only"
export interface StageMessage {
    messageId: string
    text: string
    flash: boolean
}
export const stageMessage = writable<StageMessage | null>(null)

export function publishStageMessage(sendTo: (keys: string[], data: StageMessage | null) => void) {
    sendTo(["STAGE_MESSAGE"], get(stageMessage))
}
export const unreadChatCount = derived(operatorChatMessages, (list) => list.filter((m) => !m.read && m.direction === "incoming").length)

function syncTeamChat() {
    if (get(teamAccessActive)) {
        send(STAGE, ["TEAM_CHAT_SYNC"], trimVoiceForSync(get(chatMessages)))
    }
}

function syncStageMessage() {
    if (Object.keys(get(connections).STAGE || {}).length > 0) {
        send(STAGE, ["CHAT"], get(stageChatMessages))
        send(STAGE, ["STAGE_MESSAGE"], get(stageMessage))
    }
}

let toastTimer: ReturnType<typeof setTimeout> | null = null
const TOAST_DURATION_MS = 5000 // 5 seconds

function normalizeOptions(options?: string[]): string[] | undefined {
    if (!Array.isArray(options) || !options.length) return undefined

    const cleaned = options.map((opt) => String(opt ?? "").trim()).filter(Boolean)
    return cleaned.length ? cleaned : undefined
}

const MAX_CHAT_LEN = 300
const MAX_SENDER_LEN = 32
// eslint-disable-next-line no-control-regex
const CTRL_RE = /[\u0000-\u001F\u007F]/g

export const sanitizeChatText = (raw: unknown): string => String(raw ?? "").replace(CTRL_RE, " ").trim().slice(0, MAX_CHAT_LEN)
export const sanitizeSenderName = (raw: unknown): string => String(raw ?? "").replace(CTRL_RE, "").trim().slice(0, MAX_SENDER_LEN) || "Team"

export function receiveChatMessage(data: ChatPayload, toStage = false): ChatMessage | null {
    const text = sanitizeChatText(data?.text)
    if (!text) return null

    const isOpen = get(chatOpen)
    const msg: ChatMessage = {
        id: data.id || uid(8),
        sender: sanitizeSenderName(data.sender || "External"),
        direction: "incoming",
        text,
        timestamp: Date.now(),
        options: normalizeOptions(data.options),
        callbackUrl: data.callbackUrl,
        socketId: data.socketId,
        read: isOpen,
        metadata: data.metadata
    }

    chatMessages.update((list) => [...list, msg])
    syncTeamChat()
    if (toStage) {
        stageChatMessages.update((list) => [...list, msg])
        syncStageMessage()
    }

    if (!isOpen) showChatToast(msg)

    return msg
}

export function receiveVoiceMessage(data: { sender?: string; voice?: VoiceNote; id?: string }): ChatMessage | null {
    const v = data?.voice
    if (!v?.audio || !v?.mime || !v?.durationMs) return null

    const isOpen = get(chatOpen)
    const secs = Math.max(1, Math.round(v.durationMs / 1000))
    const msg: ChatMessage = {
        id: data.id || uid(8),
        sender: sanitizeSenderName(data.sender || "Team"),
        direction: "incoming",
        text: `Voice note (${secs}s)`,
        voice: { audio: v.audio, mime: v.mime, durationMs: v.durationMs },
        timestamp: Date.now(),
        read: isOpen
    }

    // Voice notes stay strictly in team chat (never routed to stage screen or live program output)
    chatMessages.update((list) => [...list, msg])
    syncTeamChat()
    if (!isOpen) showChatToast(msg)
    return msg
}

export function sendOutgoingVoiceMessage(voice: VoiceNote, sender = "Operator"): ChatMessage | null {
    if (!voice?.audio || !voice?.mime || !voice?.durationMs) return null
    const secs = Math.max(1, Math.round(voice.durationMs / 1000))
    const msg: ChatMessage = {
        id: uid(8),
        sender: sanitizeSenderName(sender),
        direction: "outgoing",
        text: `Voice note (${secs}s)`,
        voice: { audio: voice.audio, mime: voice.mime, durationMs: voice.durationMs },
        timestamp: Date.now(),
        read: true
    }

    // Voice notes stay strictly in team chat (never routed to stage screen or live program output)
    chatMessages.update((list) => [...list, msg])
    syncTeamChat()
    return msg
}

export function formatStageSender(raw: unknown): string {
    const cleaned = String(raw ?? "").replace(CTRL_RE, "").trim()
    if (!cleaned || /^stage$/i.test(cleaned) || /^operator$/i.test(cleaned)) return "Stage"
    return `Stage · ${cleaned}`.slice(0, MAX_SENDER_LEN)
}

// C2 + R1: Stage-origin chat stays in stageChatMessages only (shown to operator via operatorChatMessages, never sent to team phones)
export function receiveStageChatMessage(data: ChatPayload): ChatMessage | null {
    const text = sanitizeChatText(data?.text)
    if (!text) return null

    const isOpen = get(chatOpen)
    const msg: ChatMessage = {
        id: data.id || uid(8),
        sender: formatStageSender(data.sender),
        direction: "incoming",
        text,
        timestamp: Date.now(),
        options: normalizeOptions(data.options),
        callbackUrl: data.callbackUrl,
        socketId: data.socketId,
        read: isOpen,
        metadata: data.metadata
    }

    stageChatMessages.update((list) => [...list, msg])
    syncStageMessage()
    if (!isOpen) showChatToast(msg)
    return msg
}

function showChatToast(msg: ChatMessage) {
    if (toastTimer) clearTimeout(toastTimer)
    chatToast.set(msg)

    toastTimer = setTimeout(() => {
        toastTimer = null
        chatToast.update((current) => (current?.id === msg.id ? null : current))
    }, TOAST_DURATION_MS)
}

export function dismissChatToast() {
    if (toastTimer) {
        clearTimeout(toastTimer)
        toastTimer = null
    }
    chatToast.set(null)
}

export function respondToChatMessage(messageId: string, value: string) {
    const timestamp = Date.now()
    let targetMessage: ChatMessage | undefined
    let inTeam = false
    let inStage = false

    const applyResponse = (list: ChatMessage[], mark: () => void) =>
        list.map((msg) => {
            if (msg.id !== messageId) return msg
            mark()
            targetMessage = {
                ...msg,
                read: true,
                response: { value, timestamp }
            }
            return targetMessage
        })

    chatMessages.update((list) => applyResponse(list, () => (inTeam = true)))
    stageChatMessages.update((list) => applyResponse(list, () => (inStage = true)))

    if (!targetMessage) return

    if (inTeam) syncTeamChat()
    if (inStage) syncStageMessage()
    chatToast.update((current) => (current?.id === messageId ? null : current))

    sendMain(Main.CHAT_RESPONSE, {
        messageId,
        value,
        timestamp,
        sender: targetMessage.sender,
        callbackUrl: targetMessage.callbackUrl,
        socketId: targetMessage.socketId,
        metadata: targetMessage.metadata
    })
}

export function sendOutgoingChatMessage(text: string, sender = "Operator", metadata?: ChatMessage["metadata"], toStage = true): ChatMessage | null {
    const trimmed = sanitizeChatText(text)
    if (!trimmed) return null

    const msg: ChatMessage = {
        id: uid(8),
        sender: sanitizeSenderName(sender),
        direction: "outgoing",
        text: trimmed,
        timestamp: Date.now(),
        read: true,
        metadata
    }

    chatMessages.update((list) => [...list, msg])
    if (toStage) {
        stageChatMessages.update((list) => [...list, msg])
        stageMessage.set({ messageId: msg.id, text: msg.text, flash: !!msg.metadata?.flash })
        syncStageMessage()
    }
    syncTeamChat()

    sendMain(Main.CHAT_MESSAGE, {
        id: msg.id,
        sender: msg.sender,
        direction: msg.direction,
        text: msg.text,
        timestamp: msg.timestamp
    })

    return msg
}

export function markAllChatRead() {
    chatMessages.update((list) => list.map((msg) => (msg.read ? msg : { ...msg, read: true })))
    stageChatMessages.update((list) => list.map((msg) => (msg.read ? msg : { ...msg, read: true })))
}

export function getChatMessages() {
    return get(operatorChatMessages)
}

// QUICK MESSAGES (preset chips sent to the stage screens)

// id of the quick message currently on the stage screens (drives the red "live" indicator)
export const liveQuickMessage = writable<string | null>(null)

const quickClear = createAutoClear(clearQuickMessage)

export function sendQuickMessage(text: string, toStage = true) {
    const settings = get(special)
    clearQuickMessage()
    // M1: Only send quick chips to stage screen when operator opted in via "Send to stage screen"
    const msg = sendOutgoingChatMessage(text, "Operator", toStage && settings.quickMessageFlash ? { flash: true } : undefined, toStage)
    if (!msg) return
    if (toStage) {
        liveQuickMessage.set(msg.id)
        quickClear.start(autoClearMs(settings.quickMessageClear))
    }
}

export function clearQuickMessage() {
    quickClear.cancel()
    const id = get(liveQuickMessage)
    if (!id) return
    liveQuickMessage.set(null)
    if (get(stageMessage)?.messageId === id) stageMessage.set(null)
    chatMessages.update((list) => list.filter((m) => m.id !== id))
    stageChatMessages.update((list) => list.filter((m) => m.id !== id))
    syncTeamChat()
    syncStageMessage()
}

export function clearStageMessage() {
    clearQuickMessage()
    stageMessage.set(null)
    syncStageMessage()
}

export function toggleChat() {
    const next = !get(chatOpen)
    if (next) {
        markAllChatRead()
        dismissChatToast()
    }
    chatOpen.set(next)
}
