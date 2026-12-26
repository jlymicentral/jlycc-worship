import { describe, expect, it } from "vitest"
import { createPaidHelpController, PAID_CONSENT_MESSAGE } from "./failureStore"

describe("Something failed — Premium AI help consent, live-safety, and Undo", () => {
    it("hides Premium AI help when no paid key exists", () => {
        const c = createPaidHelpController({ hasPaidKey: false, isOutputLive: false })
        expect(c.canShowPremiumButton()).toBe(false)
        expect(c.canRunPaidModel()).toBe(false)
        expect(c.requestPremiumHelp().allowed).toBe(false)
    })

    it("always asks explicit consent before running paid model", () => {
        const c = createPaidHelpController({ hasPaidKey: true, isOutputLive: false })
        expect(c.canShowPremiumButton()).toBe(true)
        expect(c.canRunPaidModel()).toBe(false)

        // Cannot grant consent without asking first
        expect(c.grantConsent()).toBe(false)

        const ask = c.requestPremiumHelp()
        expect(ask.needsConsent).toBe(true)
        expect(ask.message).toBe(PAID_CONSENT_MESSAGE)
        expect(c.canRunPaidModel()).toBe(false)

        expect(c.grantConsent()).toBe(true)
        expect(c.canRunPaidModel()).toBe(true)
    })

    it("blocks automatic changes while live, allows on explicit click, and supports Undo", () => {
        const c = createPaidHelpController({ hasPaidKey: true, isOutputLive: true })
        const original = { showOrb: false, micDeviceId: "mic-1" }

        // Blocked without explicit click while output is live
        const autoAttempt = c.applySuggestedFix(original, { showOrb: true }, false)
        expect(autoAttempt.applied).toBe(false)

        // Allowed on explicit click
        const clicked = c.applySuggestedFix(original, { showOrb: true }, true)
        expect(clicked.applied).toBe(true)
        expect(clicked.nextSettings).toEqual({ showOrb: true, micDeviceId: "mic-1" })

        // Undo restores exact snapshot
        expect(c.undo()).toEqual(original)
        expect(c.undo()).toBeNull()
    })

    it("H2, H4 & M2: unset/ollama stays off and MainLayout handles all failures live-safely", async () => {
        const fs = await import("node:fs")
        const llmSrc = fs.readFileSync("src/frontend/ai/llm/llmManager.ts", "utf8")
        expect(llmSrc).toContain('if (!raw || raw === "none" || raw === "ollama") return null')

        const layoutSrc = fs.readFileSync("src/frontend/MainLayout.svelte", "utf8")
        expect(layoutSrc).toContain("if ($outputLive) newToast(")
        expect(layoutSrc).toContain('activePopup.set("something_failed")')
    })
})
