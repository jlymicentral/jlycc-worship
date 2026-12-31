import { afterEach, describe, expect, it, vi } from "vitest"
import { readClipboardText } from "./caretHelper"

const clipboard = (readText: () => Promise<string>) => vi.stubGlobal("navigator", { clipboard: { readText } })
afterEach(() => vi.unstubAllGlobals())

describe("readClipboardText", () => {
    it("trims the pasted key", async () => {
        clipboard(() => Promise.resolve("  mock-key\n"))
        expect(await readClipboardText()).toBe("mock-key")
    })

    it("gives an empty string when the clipboard cannot be read", async () => {
        clipboard(() => Promise.reject(new Error("denied")))
        expect(await readClipboardText()).toBe("")
    })
})
