// Pure gate for Team Chat phone members: 6-digit one-time code, lockout, rate/length limits, and chat-only enforcement.
export const TEAM_LIMITS = {
    maxTries: 5,
    lockMs: 60_000,
    maxTextLen: 300,
    maxNameLen: 32,
    rateWindowMs: 5_000,
    maxMsgsPerWindow: 5
}

// eslint-disable-next-line no-control-regex
const CTRL_RE = /[\u0000-\u001F\u007F]/g

export const cleanText = (v: unknown, max: number): string => String(v ?? "").replace(CTRL_RE, " ").trim().slice(0, max)

export interface TeamMember {
    id: string
    name: string
    canControlSlides: boolean
    joinedAt: number
    timestamps: number[]
}

export function createTeamChatGate(now: () => number = Date.now) {
    let sessionCode = ""
    const members = new Map<string, TeamMember>()
    const fails = new Map<string, { count: number; until: number }>()

    function startSession(code: string) {
        if (!/^\d{6}$/.test(code)) throw new Error("Team code must be 6 digits")
        sessionCode = code
        fails.clear()
    }

    function endSession(): string[] {
        const kicked = [...members.keys()]
        members.clear()
        fails.clear()
        sessionCode = ""
        return kicked
    }

    function join(clientId: string, bucket: string, code: string, rawName: string): { ok: true; member: TeamMember } | { ok: false; reason: "inactive" | "locked" | "wrong_code" | "bad_name" } {
        if (!sessionCode) return { ok: false, reason: "inactive" }

        const f = fails.get(bucket) || { count: 0, until: 0 }
        if (f.until > now()) return { ok: false, reason: "locked" }

        if (String(code || "").trim() !== sessionCode) {
            f.count += 1
            if (f.count >= TEAM_LIMITS.maxTries) {
                f.count = 0
                f.until = now() + TEAM_LIMITS.lockMs
            }
            fails.set(bucket, f)
            return { ok: false, reason: "wrong_code" }
        }

        const name = cleanText(rawName, TEAM_LIMITS.maxNameLen)
        if (!name) return { ok: false, reason: "bad_name" }

        fails.delete(bucket)
        const member: TeamMember = { id: clientId, name, canControlSlides: false, joinedAt: now(), timestamps: [] }
        members.set(clientId, member)
        return { ok: true, member }
    }

    function grantSlideControl(clientId: string, allow: boolean): boolean {
        const m = members.get(clientId)
        if (!m) return false
        m.canControlSlides = allow
        return true
    }

    function acceptMessage(clientId: string, rawText: unknown): { ok: true; sender: string; text: string } | { ok: false; reason: "unauthed" | "empty" | "too_long" | "rate_limited" } {
        const m = members.get(clientId)
        if (!m || !sessionCode) return { ok: false, reason: "unauthed" }

        const raw = String(rawText ?? "").replace(CTRL_RE, " ").trim()
        if (!raw) return { ok: false, reason: "empty" }
        if (raw.length > TEAM_LIMITS.maxTextLen) return { ok: false, reason: "too_long" }

        const t = now()
        m.timestamps = m.timestamps.filter((ts) => t - ts < TEAM_LIMITS.rateWindowMs)
        if (m.timestamps.length >= TEAM_LIMITS.maxMsgsPerWindow) return { ok: false, reason: "rate_limited" }
        m.timestamps.push(t)

        return { ok: true, sender: m.name, text: raw }
    }

    function canRunSlideCommand(clientId: string): boolean {
        const m = members.get(clientId)
        return Boolean(m && sessionCode && m.canControlSlides)
    }

    function leave(clientId: string) {
        members.delete(clientId)
    }

    return {
        startSession,
        endSession,
        join,
        grantSlideControl,
        acceptMessage,
        canRunSlideCommand,
        leave,
        getMembers: () => [...members.values()],
        isActive: () => Boolean(sessionCode)
    }
}
