import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { copyFromTextField, cutFromTextField } from "./shortcutsHelper"

class FakeInput {
    selectionStart = 0
    selectionEnd = 6
    value = "secret"
    constructor(public type: string) {}
    setRangeText(text: string) {
        this.value = text
    }
    dispatchEvent() {
        return true
    }
}
const writeText = vi.fn()
vi.stubGlobal("HTMLInputElement", FakeInput)
vi.stubGlobal("HTMLTextAreaElement", class {})
vi.stubGlobal("navigator", { clipboard: { writeText } })
afterAll(() => vi.unstubAllGlobals())
beforeEach(() => writeText.mockClear())

const field = (type: string) => new FakeInput(type) as unknown as Element

describe("copy and cut from form fields", () => {
    it("never touches a password box", () => {
        const password = field("password")
        expect(copyFromTextField(password)).toBe(false)
        expect(cutFromTextField(password)).toBe(false)
        expect(writeText).not.toHaveBeenCalled()
        expect((password as any).value).toBe("secret")
    })

    it("still cuts from a text box", () => {
        const text = field("text")
        expect(cutFromTextField(text)).toBe(true)
        expect(writeText).toHaveBeenCalledWith("secret")
        expect((text as any).value).toBe("")
    })
})
