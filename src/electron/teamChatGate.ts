// Pure gate for Team Chat phone members: 6-digit one-time code, lockout, rate/length limits, and chat-only enforcement.
export const TEAM_LIMITS = {
    maxTries: 5,
    maxTotalFails: 20,
    lockMs: 60_000,
    sessionTtlMs: 8 * 60 * 60 * 1000,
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
    let sessionExpiresAt = 0
    let totalFails = 0
    const members = new Map<string, TeamMember>()
    const fails = new Map<string, { count: number; until: number; contributed: number; total: number }>()

    const activeNow = () => Boolean(sessionCode && now() < sessionExpiresAt)

    function startSession(code: string) {
        if (!/^\d{6}$/.test(code)) throw new Error("Team code must be 6 digits")
        sessionCode = code
        sessionExpiresAt = now() + TEAM_LIMITS.sessionTtlMs
        totalFails = 0
        members.clear()
        fails.clear()
    }

    function endSession(): string[] {
        const kicked = [...members.keys()]
        members.clear()
        fails.clear()
        sessionCode = ""
        sessionExpiresAt = 0
        totalFails = 0
        return kicked
    }

    function join(clientId: string, bucket: string, code: string, rawName: string): { ok: true; member: TeamMember } | { ok: false; reason: "inactive" | "locked" | "wrong_code" | "bad_name" } {
        if (!activeNow()) return { ok: false, reason: "inactive" }
        if (totalFails >= TEAM_LIMITS.maxTotalFails) return { ok: false, reason: "locked" }

        const f = fails.get(bucket) || { count: 0, until: 0, contributed: 0, total: 0 }
        if (f.until > now()) return { ok: false, reason: "locked" }

        if (String(code || "").trim() !== sessionCode) {
            // LOW: Cap each IP's contribution to the global 20-fail cap at maxTries (5) so one attacker cannot lock everyone out
            if (f.contributed < TEAM_LIMITS.maxTries) {
                f.contributed += 1
                totalFails += 1
            }
            f.total += 1
            f.count += 1
            if (f.count >= TEAM_LIMITS.maxTries) {
                f.count = 0
                f.until = f.total >= TEAM_LIMITS.maxTries * 2 ? sessionExpiresAt : now() + TEAM_LIMITS.lockMs
            }
            fails.set(bucket, f)
            return { ok: false, reason: totalFails >= TEAM_LIMITS.maxTotalFails ? "locked" : "wrong_code" }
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
        if (!m || !activeNow()) return { ok: false, reason: "unauthed" }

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
        return Boolean(m && activeNow() && m.canControlSlides)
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
        isActive: () => activeNow()
    }
}
