import { describe, expect, it } from "vitest"
import { buildTypedAlertOverlay } from "./nurseryAlert"

describe("typed scrolling alert", () => {
    it("scrolls the message on one line and ignores an empty one", () => {
        const overlay = buildTypedAlertOverlay("  Car ABC 123\n has its lights on  ")
        expect(overlay?.items[0].scrolling?.type).toBe("right_left")
        expect(overlay?.items[0].lines?.[0].text[0].value).toBe("Car ABC 123 has its lights on")
        expect(buildTypedAlertOverlay("   ")).toBeNull()
    })
})
