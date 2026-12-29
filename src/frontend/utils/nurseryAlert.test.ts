import { describe, expect, it } from "vitest"
import { buildNurseryAlertOverlay, formatNurseryAlertText, pushNurseryQueue } from "./nurseryAlert"

describe("nurseryAlert (EasyWorship guide row #32)", () => {
    it("formats nursery number and custom message alerts cleanly", () => {
        expect(formatNurseryAlertText("104")).toBe("Nursery #104 — Please see the nursery")
        expect(formatNurseryAlertText("ABC-123", "Parking")).toBe("Parking: ABC-123")
        expect(formatNurseryAlertText("   ")).toBe("")
    })

    it("builds a bottom-right overlay with the formatted alert text", () => {
        const ov = buildNurseryAlertOverlay("B-12")
        expect(ov).not.toBeNull()
        expect(ov!.name).toBe("Nursery Alert")
        expect(ov!.items[0].lines?.[0].text?.[0].value).toBe("Nursery #B-12 — Please see the nursery")
        expect(buildNurseryAlertOverlay("")).toBeNull()
    })

    it("deduplicates and caps recent nursery alert queue", () => {
        let q: string[] = []
        q = pushNurseryQueue(q, "101", 3)
        q = pushNurseryQueue(q, "102", 3)
        q = pushNurseryQueue(q, "103", 3)
        q = pushNurseryQueue(q, "101", 3)
        expect(q).toEqual(["101", "103", "102"])
    })
})
