import { describe, expect, it } from "vitest"
import {
    SETUP_WIZARD_STEPS,
    clampStep,
    formatDisplayLabel,
    isReopenMode,
    listInstalledBibles,
    nextStep,
    pickPrimaryOutputId,
    prevStep
} from "./setupWizard"

describe("setupWizard", () => {
    it("defines the 5 setup steps with no license or login", () => {
        expect(SETUP_WIZARD_STEPS.map((s) => s.id)).toEqual(["language", "bible", "mic", "output", "ai"])
        expect(SETUP_WIZARD_STEPS[0].skippable).toBe(false)
        expect(SETUP_WIZARD_STEPS[4].skippable).toBe(true)
        const joined = SETUP_WIZARD_STEPS.map((s) => `${s.label} ${s.title}`).join(" ").toLowerCase()
        expect(joined).not.toContain("license")
        expect(joined).not.toContain("login")
    })

    it("clamps and steps safely", () => {
        expect(clampStep(-3)).toBe(0)
        expect(clampStep(99)).toBe(4)
        expect(clampStep(NaN)).toBe(0)
        expect(prevStep(0)).toBe(0)
        expect(prevStep(3)).toBe(2)
        expect(nextStep(0)).toBe(1)
        expect(nextStep(4)).toBe(4)
    })

    it("detects reopen mode from popupData", () => {
        expect(isReopenMode({ reopen: true })).toBe(true)
        expect(isReopenMode({ reopen: false })).toBe(false)
        expect(isReopenMode({})).toBe(false)
        expect(isReopenMode(null)).toBe(false)
    })

    it("formats display labels", () => {
        expect(formatDisplayLabel({ id: 1, primary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 } }, 0, false)).toBe("Screen 1 (1920×1080) · Primary")
        expect(formatDisplayLabel({ id: 2, internal: false, bounds: { x: 1920, y: 0, width: 1280, height: 720 } }, 1, true)).toBe("Screen 2 (1280×720) · External")
    })

    it("picks primary audience output over invisible or stage outputs", () => {
        expect(
            pickPrimaryOutputId({
                stage: { stageOutput: "s1" },
                hidden: { invisible: true },
                default: {}
            })
        ).toBe("default")
        expect(pickPrimaryOutputId({})).toBe("")
    })

    it("lists only installed local bibles not in missingIds", () => {
        const list = listInstalledBibles(
            {
                kjv: { name: "King James Version", metadata: { abbreviation: "KJV" } },
                apiBible: { name: "Online NIV", api: true },
                gone: { name: "Missing Bible" },
                asv: { name: "American Standard Version" }
            },
            ["gone"]
        )
        expect(list).toEqual([
            { id: "asv", name: "American Standard Version", abbreviation: "" },
            { id: "kjv", name: "King James Version", abbreviation: "KJV" }
        ])
    })
})
