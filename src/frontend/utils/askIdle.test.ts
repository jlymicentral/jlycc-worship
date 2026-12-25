import { get, writable } from "svelte/store"
import { describe, expect, it, vi } from "vitest"
import { askWhileIdle } from "./askIdle"

const s = vi.hoisted(() => ({}) as any)
vi.mock("../stores", () => Object.assign(s, { activePopup: writable(null), popupData: writable({}) }))
vi.mock("./updateStatus", () => ({ outputLive: (s.live = writable(false)) }))
vi.mock("./popup", () => ({ waitForPopupData: () => new Promise((resolve) => (s.answer = resolve)) }))

async function ask(run: () => void) {
    s.live.set(false)
    s.activePopup.set(null)
    const result = askWhileIdle("?")
    run()
    return result
}

describe("askWhileIdle", () => {
    it("is an answer only when Yes or No was clicked", async () => {
        expect(await ask(() => s.answer(true))).toBe(true)
        expect(await ask(() => s.answer(false))).toBe(false)
        expect(await ask(() => s.answer(undefined))).toBeNull() // dismissed or replaced
        expect(get(s.popupData as any)).toMatchObject({ explicitNo: true })
    })

    it("an output that opens leaves it unanswered", async () => {
        expect(
            await ask(() => {
                s.live.set(true)
                s.answer(false)
            })
        ).toBeNull()
    })
})
