import { describe, expect, it, vi } from "vitest"

vi.mock("electron", () => ({ app: { on: vi.fn() }, Menu: {} }))
import { editMenuItems } from "./editContextMenu"

const flags = { canCut: true, canCopy: true, canPaste: true }
const params = (more: object) => ({ isEditable: true, formControlType: "text-area", misspelledWord: "", dictionarySuggestions: [], editFlags: flags, ...more }) as any

describe("editMenuItems", () => {
    it("offers Cut/Copy/Paste/Select All on form fields only", () => {
        const contents = { paste: vi.fn() } as any
        const items = editMenuItems(contents, params({})) as any[]
        expect(items.map((i) => i.label).filter(Boolean)).toEqual(["Cut", "Copy", "Paste", "Select All"])
        items.find((i) => i.label === "Paste").click()
        expect(contents.paste).toHaveBeenCalled()
        expect(editMenuItems(contents, params({ isEditable: false }))).toEqual([])
        expect(editMenuItems(contents, params({ formControlType: "none" }))).toEqual([])
    })
})
