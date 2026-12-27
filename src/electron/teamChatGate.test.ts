import { describe, expect, it } from "vitest"
import { createTeamChatGate, TEAM_LIMITS } from "./teamChatGate"

describe("teamChatGate (operator <-> 2 clients, lockout, End access, chat-only)", () => {
    it("allows 2 phone clients to join with 6-digit code, blocks slide control by default, and supports End access", () => {
        let clock = 10_000
        const gate = createTeamChatGate(() => clock)
        gate.startSession("482910")

        const j1 = gate.join("phone-1", "web", "482910", "Sarah")
        const j2 = gate.join("phone-2", "web", "482910", "Mark")
        expect(j1.ok).toBe(true)
        expect(j2.ok).toBe(true)
        expect(gate.getMembers()).toHaveLength(2)

        // Chat-only by default: neither client can control slides
        expect(gate.canRunSlideCommand("phone-1")).toBe(false)
        expect(gate.canRunSlideCommand("phone-2")).toBe(false)

        // Operator grants slide control to Sarah only
        expect(gate.grantSlideControl("phone-1", true)).toBe(true)
        expect(gate.canRunSlideCommand("phone-1")).toBe(true)
        expect(gate.canRunSlideCommand("phone-2")).toBe(false)

        // Both clients can send messages
        expect(gate.acceptMessage("phone-1", "Repeat chorus")).toEqual({ ok: true, sender: "Sarah", text: "Repeat chorus" })
        expect(gate.acceptMessage("phone-2", "Mic up")).toEqual({ ok: true, sender: "Mark", text: "Mic up" })

        // End access disconnects everyone and invalidates the session
        const kicked = gate.endSession()
        expect(kicked.sort()).toEqual(["phone-1", "phone-2"])
        expect(gate.isActive()).toBe(false)
        expect(gate.acceptMessage("phone-1", "Still here?")).toEqual({ ok: false, reason: "unauthed" })
        expect(gate.join("phone-3", "web", "482910", "Late")).toEqual({ ok: false, reason: "inactive" })
    })

    it("locks out after 5 wrong 6-digit codes for 60s", () => {
        let clock = 1_000
        const gate = createTeamChatGate(() => clock)
        gate.startSession("123456")

        for (let i = 0; i < TEAM_LIMITS.maxTries; i++) {
            expect(gate.join(`p-${i}`, "web", "000000", "Attacker")).toEqual({ ok: false, reason: "wrong_code" })
        }
        // Even the right code is locked out during the 60s window
        expect(gate.join("p-ok", "web", "123456", "Real")).toEqual({ ok: false, reason: "locked" })

        // After 60s, right code succeeds
        clock += TEAM_LIMITS.lockMs + 1
        expect(gate.join("p-ok", "web", "123456", "Real").ok).toBe(true)
    })

    it("enforces message length and rate limits and strips control characters", () => {
        let clock = 5_000
        const gate = createTeamChatGate(() => clock)
        gate.startSession("654321")
        gate.join("p1", "web", "654321", "Alex\x00\x07")

        expect(gate.acceptMessage("p1", "x".repeat(TEAM_LIMITS.maxTextLen + 1))).toEqual({ ok: false, reason: "too_long" })

        for (let i = 0; i < TEAM_LIMITS.maxMsgsPerWindow; i++) {
            const res = gate.acceptMessage("p1", `msg ${i}`)
            expect(res.ok).toBe(true)
            if (res.ok) expect(res.sender).toBe("Alex")
        }
        expect(gate.acceptMessage("p1", "spam")).toEqual({ ok: false, reason: "rate_limited" })

        clock += TEAM_LIMITS.rateWindowMs + 1
        expect(gate.acceptMessage("p1", "Ready").ok).toBe(true)
    })

    it("M4 + LOW: per-IP cap prevents one attacker from burning the 20-fail global cap, and enforces 8h session expiry", () => {
        let clock = 10_000
        const gate = createTeamChatGate(() => clock)
        gate.startSession("777888")

        // One attacker IP repeatedly failing (even across lockout windows) cannot lock out another IP
        for (let round = 0; round < 3; round++) {
            for (let i = 0; i < TEAM_LIMITS.maxTries; i++) {
                gate.join(`att-${round}-${i}`, "10.0.0.1", "000000", "Attacker")
            }
            clock += TEAM_LIMITS.lockMs + 1
        }
        // Legitimate teammate on another IP can still join!
        expect(gate.join("teammate", "10.0.0.2", "777888", "Sarah").ok).toBe(true)

        // Spread 20 wrong tries across 4 different IPs (5 each) -> global cap locks the session
        gate.startSession("777888")
        for (let ip = 1; ip <= 4; ip++) {
            for (let i = 0; i < TEAM_LIMITS.maxTries; i++) {
                const res = gate.join(`p-${ip}-${i}`, `10.0.1.${ip}`, "000000", "Bot")
                expect(res.ok).toBe(false)
            }
        }
        expect(gate.join("legit", "10.0.99.99", "777888", "Sarah")).toEqual({ ok: false, reason: "locked" })

        // New session resets cap, then expires after sessionTtlMs
        gate.startSession("112233")
        expect(gate.isActive()).toBe(true)
        clock += TEAM_LIMITS.sessionTtlMs + 1
        expect(gate.isActive()).toBe(false)
        expect(gate.join("late", "10.0.0.1", "112233", "Late")).toEqual({ ok: false, reason: "inactive" })
    })

    it("validates TEAM_VOICE clips (type, 30s cap, size cap, auth, rate limit, End access)", () => {
        let clock = 20_000
        const gate = createTeamChatGate(() => clock)
        gate.startSession("334455")

        // Unauthenticated client rejected
        expect(gate.acceptVoice("anon", { audio: "T2dnUw==", mime: "audio/webm", durationMs: 2000 })).toEqual({ ok: false, reason: "unauthed" })

        gate.join("p1", "web", "334455", "Sarah")
        // Valid voice clip passes
        const ok = gate.acceptVoice("p1", { audio: "T2dnUw==", mime: "audio/webm;codecs=opus", durationMs: 4500 })
        expect(ok).toEqual({ ok: true, sender: "Sarah", voice: { audio: "T2dnUw==", mime: "audio/webm;codecs=opus", durationMs: 4500 } })

        // Disallowed MIME type rejected
        expect(gate.acceptVoice("p1", { audio: "T2dnUw==", mime: "application/javascript", durationMs: 2000 })).toEqual({ ok: false, reason: "bad_type" })

        // Over 30s rejected
        expect(gate.acceptVoice("p1", { audio: "T2dnUw==", mime: "audio/mp4", durationMs: 30_001 })).toEqual({ ok: false, reason: "too_long" })

        // Oversized audio rejected
        expect(gate.acceptVoice("p1", { audio: "A".repeat(TEAM_LIMITS.maxVoiceBase64 + 10), mime: "audio/webm", durationMs: 5000 })).toEqual({ ok: false, reason: "too_large" })

        // End access revokes voice sending immediately
        gate.endSession()
        expect(gate.acceptVoice("p1", { audio: "T2dnUw==", mime: "audio/webm", durationMs: 2000 })).toEqual({ ok: false, reason: "unauthed" })
    })
})
