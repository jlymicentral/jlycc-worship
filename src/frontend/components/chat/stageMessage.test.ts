import { get } from "svelte/store"
import { describe, expect, it, vi } from "vitest"
import { chatMessages, clearStageMessage, formatStageSender, getChatMessages, markAllChatRead, operatorChatMessages, publishStageMessage, receiveChatMessage, receiveStageChatMessage, respondToChatMessage, sendOutgoingChatMessage, sendQuickMessage, stageChatMessages, stageMessage, unreadChatCount } from "./chat"

vi.mock("../../IPC/main", () => ({ sendMain: vi.fn() }))
vi.mock("../../utils/request", () => ({ send: vi.fn() }))

describe("message on the stage screen", () => {
    it("shows the latest operator message, and clearing keeps the chat history", () => {
        sendOutgoingChatMessage("Offering next")
        const sendTo = vi.fn()
        publishStageMessage(sendTo)
        expect(sendTo.mock.calls[0][1].text).toBe("Offering next")
        // the main process would deliver a payload with `id` to that output id only, i.e. to nobody
        expect(sendTo.mock.calls[0][1]).not.toHaveProperty("id")

        clearStageMessage()
        publishStageMessage(sendTo)
        expect(sendTo).toHaveBeenLastCalledWith(["STAGE_MESSAGE"], null)
        expect(get(chatMessages).map((m) => m.text)).toContain("Offering next")
    })

    it("clears a quick message from the screen and from the chat", () => {
        sendQuickMessage("Wrap up")
        expect(get(stageMessage)?.text).toBe("Wrap up")
        clearStageMessage()
        expect(get(stageMessage)).toBeNull()
        expect(get(chatMessages).map((m) => m.text)).not.toContain("Wrap up")
    })

    it("R1 + R2: merges stage & team messages for operator, keeps lists isolated, formats Stage sender, and routes API to both", () => {
        chatMessages.set([])
        stageChatMessages.set([])

        expect(formatStageSender("Drums")).toBe("Stage · Drums")
        expect(formatStageSender("Operator")).toBe("Stage")
        expect(formatStageSender("")).toBe("Stage")

        const stageMsg = receiveStageChatMessage({ sender: "Drums", text: "Need monitor" })!
        const teamMsg = receiveChatMessage({ sender: "Sarah", text: "Team note" })!
        const apiMsg = receiveChatMessage({ sender: "Companion", text: "API alert" }, true)!

        // Operator sees all 3 merged, with unread count including stage + team + API
        expect(new Set(get(operatorChatMessages).map((m) => m.text))).toEqual(new Set(["Need monitor", "Team note", "API alert"]))
        expect(new Set(getChatMessages().map((m) => m.text))).toEqual(new Set(["Need monitor", "Team note", "API alert"]))
        expect(get(unreadChatCount)).toBe(3)

        // Stage list has ONLY stage-origin + API (never team-only)
        expect(get(stageChatMessages).map((m) => m.text)).toEqual(["Need monitor", "API alert"])
        // Team list has ONLY team + API (never stage-only)
        expect(get(chatMessages).map((m) => m.text)).toEqual(["Team note", "API alert"])

        // Reply works on stage-origin messages too, and markAllChatRead clears both lists
        respondToChatMessage(stageMsg.id, "On it")
        expect(get(stageChatMessages).find((m) => m.id === stageMsg.id)?.response?.value).toBe("On it")
        expect(teamMsg.id).toBeTruthy()
        expect(apiMsg.id).toBeTruthy()
        markAllChatRead()
        expect(get(unreadChatCount)).toBe(0)
    })
})
