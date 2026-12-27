// Pure gate for Team Chat phone members: 6-digit one-time code, lockout, rate/length limits, and chat-only enforcement.
export const TEAM_LIMITS = {
    maxTries: 5,
    maxTotalFails: 20,
    lockMs: 60_000,
    sessionTtlMs: 8 * 60 * 60 * 1000,
    maxTextLen: 300,
    maxNameLen: 32,
    rateWindowMs: 5_000,
    maxMsgsPerWindow: 5,
    maxVoiceMs: 30_000,
    maxVoiceBytes: 256 * 1024,
    maxVoiceBase64: 350 * 1024
}

export const ALLOWED_VOICE_MIME_RE = /^audio\/(webm|ogg|mp4|mpeg)(;\s*codecs=[a-zA-Z0-9.,_-]+)?$/i
const BASE64_RE = /^[A-Za-z0-9+/]+=*$/

export interface ValidVoiceNote {
    audio: string
    mime: string
    durationMs: number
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

    function acceptVoice(
        clientId: string,
        raw: unknown
    ): { ok: true; sender: string; voice: ValidVoiceNote } | { ok: false; reason: "unauthed" | "bad_type" | "bad_audio" | "too_long" | "too_large" | "rate_limited" } {
        const m = members.get(clientId)
        if (!m || !activeNow()) return { ok: false, reason: "unauthed" }

        const v = raw as any
        if (!v || typeof v !== "object") return { ok: false, reason: "bad_audio" }
        const mime = typeof v.mime === "string" ? v.mime.trim() : ""
        if (!ALLOWED_VOICE_MIME_RE.test(mime)) return { ok: false, reason: "bad_type" }

        const durationMs = typeof v.durationMs === "number" ? Math.round(v.durationMs) : 0
        if (!Number.isFinite(durationMs) || durationMs <= 0) return { ok: false, reason: "bad_audio" }
        if (durationMs > TEAM_LIMITS.maxVoiceMs) return { ok: false, reason: "too_long" }

        const audio = typeof v.audio === "string" ? v.audio.trim() : ""
        if (audio.length < 4 || !BASE64_RE.test(audio)) return { ok: false, reason: "bad_audio" }
        if (audio.length > TEAM_LIMITS.maxVoiceBase64) return { ok: false, reason: "too_large" }
        const decodedBytes = Math.floor((audio.length * 3) / 4) - (audio.endsWith("==") ? 2 : audio.endsWith("=") ? 1 : 0)
        if (decodedBytes > TEAM_LIMITS.maxVoiceBytes) return { ok: false, reason: "too_large" }

        const t = now()
        m.timestamps = m.timestamps.filter((ts) => t - ts < TEAM_LIMITS.rateWindowMs)
        if (m.timestamps.length >= TEAM_LIMITS.maxMsgsPerWindow) return { ok: false, reason: "rate_limited" }
        m.timestamps.push(t)

        return { ok: true, sender: m.name, voice: { audio, mime, durationMs } }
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
        acceptVoice,
        canRunSlideCommand,
        leave,
        getMembers: () => [...members.values()],
        isActive: () => activeNow()
    }
}
