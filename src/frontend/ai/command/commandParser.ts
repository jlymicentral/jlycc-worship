import { detectReferences } from "../../components/drawer/bible/listenDetector"

export type LocalCommand =
    | { type: "next_slide" }
    | { type: "previous_slide" }
    | { type: "black" }
    | { type: "clear" }
    | { type: "go_live" }
    | { type: "start_countdown"; seconds: number; label: string }
    | { type: "preview_verse"; reference: string; book: string; chapter: number; verseStart: number; verseEnd?: number }
    | { type: "preview_song"; query: string }
    | { type: "share_team" }

export const ALLOWED_AI_COMMANDS = new Set<LocalCommand["type"]>([
    "next_slide",
    "previous_slide",
    "black",
    "clear",
    "go_live",
    "start_countdown",
    "preview_verse",
    "preview_song"
])

export const BLOCKED_COMMAND_RE = /\b(delete|remove|erase|wipe|format|settings|config|password|key|quit|exit|close|shutdown|shell|exec)\b/i

const NEXT_RE = /^(next(\s+slide)?|forward|susunod(\s+na\s+slide)?)$/i
const BACK_RE = /^(back|prev|previous(\s+slide)?|balik|nakaraan(\s+na\s+slide)?)$/i
const BLACK_RE = /^(black|blackout|black\s+screen|itim|patayin(\s+ang\s+screen)?)$/i
const CLEAR_RE = /^(clear(\s+all|\s+screen)?|linisin|burahin)$/i
const SHARE_RE = /^(share(\s+to\s+team)?|team\s+access|ibahagi)$/i
const COUNTDOWN_RE = /^(?:countdown|timer|bilang)\s+(\d{1,3})(?:\s*(m|min|mins|minute|minutes|minuto|s|sec|secs|second|seconds|segundo))?$/i
const OPEN_SONG_RE = /^(?:open(?:\s+song)?|song|play\s+song|buksan(?:\s+ang\s+kanta)?|kanta)\s+(.+)$/i

/**
 * Parses simple English & Tagalog operator commands locally with ZERO LLM calls.
 * Works even when no AI provider is signed in.
 */
export function parseLocalCommand(raw: string): LocalCommand | null {
    const text = raw.trim()
    if (!text) return null

    if (NEXT_RE.test(text)) return { type: "next_slide" }
    if (BACK_RE.test(text)) return { type: "previous_slide" }
    if (BLACK_RE.test(text)) return { type: "black" }
    if (CLEAR_RE.test(text)) return { type: "clear" }
    if (SHARE_RE.test(text)) return { type: "share_team" }

    const cd = text.match(COUNTDOWN_RE)
    if (cd) {
        const n = Math.max(1, Math.min(180, parseInt(cd[1], 10)))
        const unit = (cd[2] || "m").toLowerCase()
        const isSec = unit.startsWith("s")
        const seconds = isSec ? n : n * 60
        return { type: "start_countdown", seconds, label: isSec ? `${n}s` : `${n} min` }
    }

    const song = text.match(OPEN_SONG_RE)
    if (song) {
        const query = song[1].trim()
        if (query) return { type: "preview_song", query }
    }

    // Reuse existing Bible reference detector (English + Tagalog)
    const det = detectReferences(text, { language: "both" })
    if (det.top) {
        const r = det.top
        const reference = r.reference || (r.endVerse && r.endVerse !== r.startVerse ? `${r.book} ${r.chapter}:${r.startVerse}-${r.endVerse}` : `${r.book} ${r.chapter}:${r.startVerse}`)
        return { type: "preview_verse", reference, book: r.book, chapter: r.chapter, verseStart: r.startVerse, verseEnd: r.endVerse && r.endVerse !== r.startVerse ? r.endVerse : undefined }
    }

    return null
}

export interface ValidatedAiCommand {
    ok: boolean
    command?: LocalCommand
    reply?: string
    rejectedReason?: string
}

/**
 * Strictly validates model-returned JSON against ALLOWED_AI_COMMANDS.
 * Rejects any delete, settings, close, or unknown command.
 */
export function validateAiCommand(raw: any): ValidatedAiCommand {
    if (!raw || typeof raw !== "object") return { ok: false, rejectedReason: "Invalid AI response format" }
    const reply = typeof raw.reply === "string" ? raw.reply.trim() : ""
    const action = typeof raw.action === "string" ? raw.action.trim() : ""

    if (!action || action === "none") return { ok: true, reply: reply || "No action taken." }

    if (!ALLOWED_AI_COMMANDS.has(action as LocalCommand["type"])) {
        return { ok: false, rejectedReason: `Action "${action}" is not allowed.` }
    }

    const args = raw.args && typeof raw.args === "object" ? raw.args : {}

    if (action === "next_slide" || action === "previous_slide" || action === "black" || action === "clear" || action === "go_live") {
        return { ok: true, command: { type: action }, reply }
    }

    if (action === "start_countdown") {
        const secs = Number(args.seconds)
        if (!Number.isFinite(secs) || secs < 1 || secs > 10800) {
            return { ok: false, rejectedReason: "Countdown duration must be between 1 and 10800 seconds." }
        }
        const rounded = Math.round(secs)
        const label = rounded >= 60 && rounded % 60 === 0 ? `${rounded / 60} min` : `${rounded}s`
        return { ok: true, command: { type: "start_countdown", seconds: rounded, label }, reply }
    }

    if (action === "preview_song") {
        const query = typeof args.query === "string" ? args.query.trim() : ""
        if (!query || query.length > 120) return { ok: false, rejectedReason: "Missing song title." }
        return { ok: true, command: { type: "preview_song", query }, reply }
    }

    if (action === "preview_verse") {
        const refText = typeof args.reference === "string" ? args.reference.trim() : ""
        const det = detectReferences(refText, { language: "both" })
        if (!det.top) return { ok: false, rejectedReason: "Could not verify Scripture reference." }
        const r = det.top
        const reference = r.reference || (r.endVerse && r.endVerse !== r.startVerse ? `${r.book} ${r.chapter}:${r.startVerse}-${r.endVerse}` : `${r.book} ${r.chapter}:${r.startVerse}`)
        return { ok: true, command: { type: "preview_verse", reference, book: r.book, chapter: r.chapter, verseStart: r.startVerse, verseEnd: r.endVerse && r.endVerse !== r.startVerse ? r.endVerse : undefined }, reply }
    }

    return { ok: false, rejectedReason: `Unsupported action "${action}".` }
}

export function generateSixDigitCode(rand: () => number = () => {
    const arr = new Uint32Array(1)
    crypto.getRandomValues(arr)
    return arr[0] % 1_000_000
}): string {
    return String(Math.abs(Math.floor(rand())) % 1_000_000).padStart(6, "0")
}

export const COMMAND_LLM_SYSTEM_PROMPT = `You are a concise worship-presentation assistant for My Worship.
Convert the operator's request into ONE safe JSON command from this exact allow-list:
- "next_slide" (advance live slide)
- "previous_slide" (go back one slide)
- "black" (toggle black screen)
- "clear" (clear live screen)
- "preview_verse" with args: { "reference": "John 3:16" } (ALWAYS previews first, never auto-live)
- "preview_song" with args: { "query": "Amazing Grace" } (ALWAYS previews first, never auto-live)
- "start_countdown" with args: { "seconds": 300 }
- "none" (if the request is a question or not allowed, e.g. deleting items or changing settings)
NEVER output delete, settings, quit, or shell commands. Keep "reply" under 18 words in English.`

export const COMMAND_LLM_SCHEMA = {
    type: "object",
    properties: {
        action: { type: "string" },
        args: {
            type: "object",
            properties: {
                reference: { type: "string" },
                query: { type: "string" },
                seconds: { type: "number" }
            }
        },
        reply: { type: "string" }
    },
    required: ["action", "reply"]
}
