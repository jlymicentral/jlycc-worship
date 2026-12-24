import { get } from "svelte/store"
import { describe, expect, it, vi } from "vitest"
import { chatMessages, clearStageMessage, publishStageMessage, sendOutgoingChatMessage, sendQuickMessage, stageMessage } from "./chat"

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
})
