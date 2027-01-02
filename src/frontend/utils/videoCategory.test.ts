import { describe, expect, it } from "vitest"
import { videoCategory, VIDEO_CATEGORIES } from "./videoCategory"

describe("videoCategory", () => {
    it("picks the first matching category, seasons before generic words", () => {
        expect(videoCategory("Christmas Star Night Sky Loop")).toBe("Christmas")
        expect(videoCategory("Radiant Golden Light Beams with Holy Cross")).toBe("Easter & Cross")
        expect(videoCategory("Easter Sunrise Clouds")).toBe("Easter & Cross")
        expect(videoCategory("Heavenly Clouds Worship Background")).toBe("Heaven & Clouds")
        expect(videoCategory("Mountain River 4K")).toBe("Nature")
        expect(videoCategory("Galaxy Nebula Flythrough")).toBe("Space")
        expect(videoCategory("Gold Particles Abstract")).toBe("Particles & Abstract")
        expect(videoCategory("Worship Background 7")).toBe("Other")
        expect(videoCategory("")).toBe("Other")
    })

    it("does not match words inside other words", () => {
        expect(videoCategory("Starting Over")).toBe("Other")
        expect(videoCategory("River crossing")).toBe("Nature")
        expect(videoCategory("Crossfade Intro")).toBe("Other")
        expect(videoCategory("Worship Loop 4K")).toBe("Other")
        expect(videoCategory("Lighthouse at Dawn")).toBe("Other")
        expect(videoCategory("Lightning Storm")).toBe("Other")
        expect(VIDEO_CATEGORIES.at(-1)).toBe("Other")
    })
})
