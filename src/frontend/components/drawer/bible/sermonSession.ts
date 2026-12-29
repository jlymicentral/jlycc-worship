import { get, writable } from "svelte/store"
import { liveDetections, liveTranscriptLines, resetLiveSermonState, type LiveDetection, type TranscriptLine } from "./liveSermon"

// P1 #6: Sermon session archive & export (Markdown, printable PDF/HTML, Word-compatible DOC/XML).
// Zero external dependencies; stored locally in localStorage.

const STORAGE_KEY = "mw.sermonSessions.v1"
const MAX_SESSIONS = 25

export interface SermonSession {
    id: string
    title: string
    startedAt: number
    endedAt: number
    transcript: TranscriptLine[]
    detections: LiveDetection[]
    notes?: string
}

function readStored(): SermonSession[] {
    try {
        const raw = globalThis.localStorage?.getItem?.(STORAGE_KEY)
        if (!raw) return []
        const parsed = JSON.parse(raw)
        return Array.isArray(parsed) ? parsed : []
    } catch {
        return []
    }
}

function writeStored(list: SermonSession[]) {
    try {
        globalThis.localStorage?.setItem?.(STORAGE_KEY, JSON.stringify(list.slice(0, MAX_SESSIONS)))
    } catch {}
}

export const sermonSessions = writable<SermonSession[]>(readStored())

export function endCurrentSermonSession(title?: string, nowMs = Date.now()): SermonSession | null {
    const transcript = get(liveTranscriptLines)
    const detections = get(liveDetections)
    if (!transcript.length && !detections.length) return null

    const startedAt = transcript[0]?.at || detections[detections.length - 1]?.heardAt || nowMs
    const dateLabel = new Date(startedAt).toLocaleDateString([], { year: "numeric", month: "short", day: "numeric" })
    const session: SermonSession = {
        id: `sermon-${nowMs}`,
        title: (title || `Sermon — ${dateLabel}`).trim(),
        startedAt,
        endedAt: nowMs,
        transcript: [...transcript],
        detections: [...detections]
    }
    const next = [session, ...get(sermonSessions)].slice(0, MAX_SESSIONS)
    sermonSessions.set(next)
    writeStored(next)
    resetLiveSermonState()
    return session
}

export function deleteSermonSession(id: string) {
    const next = get(sermonSessions).filter((s) => s.id !== id)
    sermonSessions.set(next)
    writeStored(next)
}

export function buildSermonNotesPrompt(s: SermonSession): { systemPrompt: string; prompt: string } {
    const verses = s.detections.map((d) => `- ${d.reference}${d.verseText ? `: ${d.verseText}` : ""}`).join("\n")
    const transcript = s.transcript
        .map((t) => t.text)
        .join("\n")
        .slice(0, 12000)
    return {
        systemPrompt: "You write concise, clear church sermon notes from a live sermon transcript. Include: Main Theme, Key Points (3-5 bullets), Referenced Scriptures, and Practical Application. Use plain Markdown.",
        prompt: `Sermon title: ${s.title}\n\nDetected Scriptures:\n${verses || "(none)"}\n\nTranscript:\n${transcript || "(empty)"}`
    }
}

export async function generateSermonNotes(
    sessionId: string,
    askAi: (req: { systemPrompt: string; prompt: string }) => Promise<{ ok?: boolean; text?: string; error?: string }>
): Promise<{ ok: boolean; notes?: string; error?: string }> {
    const list = get(sermonSessions)
    const session = list.find((s) => s.id === sessionId)
    if (!session) return { ok: false, error: "Session not found." }
    if (!session.transcript.length && !session.detections.length) return { ok: false, error: "No transcript or verses in this session." }

    const req = buildSermonNotesPrompt(session)
    const res = await askAi(req)
    const notes = String(res?.text || "").trim()
    if (!res?.ok || !notes) return { ok: false, error: res?.error || "Connect an AI account in Settings > AI to generate sermon notes." }

    const next = list.map((s) => (s.id === sessionId ? { ...s, notes } : s))
    sermonSessions.set(next)
    writeStored(next)
    return { ok: true, notes }
}

const escHtml = (s: string) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
const fmtTime = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })

export function formatSessionMarkdown(s: SermonSession): string {
    const lines: string[] = [
        `# ${s.title}`,
        ``,
        `- Date: ${new Date(s.startedAt).toISOString()}`,
        `- Detected verses: ${s.detections.length}`,
        `- Transcript lines: ${s.transcript.length}`,
        ``
    ]
    if (s.notes) {
        lines.push(`## Sermon Notes`, ``, s.notes.trim(), ``)
    }
    lines.push(`## Detected Verses`, ``)
    if (!s.detections.length) lines.push(`_None_`)
    for (const d of s.detections) {
        lines.push(`- **${d.reference}** (${Math.round(d.confidence * 100)}%, ${fmtTime(d.heardAt)})${d.verseText ? ` — ${d.verseText}` : ""}`)
    }
    lines.push(``, `## Transcript`, ``)
    for (const t of s.transcript) {
        lines.push(`- [${fmtTime(t.at)}] ${t.text}`)
    }
    return lines.join("\n") + "\n"
}

export function formatSessionHtml(s: SermonSession): string {
    const verses = s.detections
        .map((d) => `<li><strong>${escHtml(d.reference)}</strong> (${Math.round(d.confidence * 100)}%, ${escHtml(fmtTime(d.heardAt))})${d.verseText ? ` &mdash; ${escHtml(d.verseText)}` : ""}</li>`)
        .join("\n")
    const transcript = s.transcript.map((t) => `<p><small>[${escHtml(fmtTime(t.at))}]</small> ${escHtml(t.text)}</p>`).join("\n")
    const notesBlock = s.notes
        ? `<h2>Sermon Notes</h2>\n<div style="white-space:pre-wrap;background:#f8fafc;border:1px solid #e2e8f0;padding:12px 16px;border-radius:8px;">${escHtml(s.notes)}</div>\n`
        : ""
    return `<!doctype html>
<html><head><meta charset="utf-8"><title>${escHtml(s.title)}</title>
<style>body{font-family:system-ui,sans-serif;max-width:760px;margin:24px auto;line-height:1.5;color:#111}h1{margin-bottom:4px}h2{margin-top:24px;border-bottom:1px solid #ddd;padding-bottom:4px}small{color:#666}</style>
</head><body>
<h1>${escHtml(s.title)}</h1>
<p><small>${escHtml(new Date(s.startedAt).toLocaleString())}</small></p>
${notesBlock}<h2>Detected Verses (${s.detections.length})</h2>
<ul>${verses || "<li>None</li>"}</ul>
<h2>Transcript (${s.transcript.length})</h2>
${transcript || "<p>None</p>"}
</body></html>`
}

// Word-compatible WordprocessingML HTML document (.doc) that opens cleanly in Microsoft Word, LibreOffice, and Google Docs.
export function formatSessionWordDoc(s: SermonSession): string {
    return `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">${formatSessionHtml(s).replace(/^<!doctype html>\s*<html>/i, "")}`
}

export function exportSessionFile(s: SermonSession, format: "md" | "pdf" | "doc") {
    const slug = s.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "sermon"
    if (format === "pdf") {
        const win = window.open("", "_blank", "width=820,height=900")
        if (!win) return
        win.document.write(formatSessionHtml(s))
        win.document.close()
        win.focus()
        win.print()
        return
    }
    const content = format === "md" ? formatSessionMarkdown(s) : formatSessionWordDoc(s)
    const mime = format === "md" ? "text/markdown;charset=utf-8" : "application/msword;charset=utf-8"
    const ext = format === "md" ? "md" : "doc"
    const blob = new Blob([content], { type: mime })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `${slug}.${ext}`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
}
