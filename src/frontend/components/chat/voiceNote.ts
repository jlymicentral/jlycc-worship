import type { VoiceNote } from "../../../types/Chat"

export const MAX_VOICE_MS = 30_000
export const MAX_VOICE_BYTES = 256 * 1024

export function formatVoiceDuration(ms: number): string {
    const s = Math.max(1, Math.round((ms || 0) / 1000))
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`
}

export function pickVoiceMime(): string {
    if (typeof MediaRecorder === "undefined" || !MediaRecorder.isTypeSupported) return ""
    for (const mime of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"]) {
        if (MediaRecorder.isTypeSupported(mime)) return mime
    }
    return ""
}

export function extForVoiceMime(mime: string): string {
    if (/mp4/i.test(mime)) return "m4a"
    if (/ogg/i.test(mime)) return "ogg"
    if (/mpeg/i.test(mime)) return "mp3"
    return "webm"
}

export function voiceToBlob(voice: VoiceNote): Blob {
    const bin = atob(voice.audio)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return new Blob([bytes], { type: voice.mime || "audio/webm" })
}

export async function shareVoiceNote(voice: VoiceNote, sender: string, id: string): Promise<void> {
    const blob = voiceToBlob(voice)
    const ext = extForVoiceMime(voice.mime)
    const safeSender = (sender || "team").replace(/[^a-z0-9_-]/gi, "_").slice(0, 20) || "team"
    const filename = `myworship-${safeSender}-${id || Date.now()}.${ext}`

    try {
        const file = new File([blob], filename, { type: blob.type })
        if (typeof navigator !== "undefined" && navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
            await navigator.share({ files: [file], title: `Voice from ${sender || "Team"}` })
            return
        }
    } catch (err: any) {
        if (err?.name === "AbortError") return
    }

    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 5000)
}

export async function encodeBlobToBase64(blob: Blob): Promise<string> {
    const buf = new Uint8Array(await blob.arrayBuffer())
    let bin = ""
    for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i])
    return btoa(bin)
}

export const SYNC_MAX_VOICE_CLIPS = 8
export const SYNC_MAX_VOICE_BYTES = 2 * 1024 * 1024 // well below webRemote 8 MB cap

export function trimVoiceForSync<T extends { id: string; voice?: { audio?: string } }>(
    list: T[],
    maxBytes = SYNC_MAX_VOICE_BYTES,
    maxClips = SYNC_MAX_VOICE_CLIPS
): T[] {
    let usedBytes = 0
    let usedClips = 0
    const keepAudio = new Set<string>()
    for (let i = list.length - 1; i >= 0; i--) {
        const m = list[i]
        const audioLen = m.voice?.audio?.length || 0
        if (!audioLen) continue
        if (usedClips < maxClips && usedBytes + audioLen <= maxBytes) {
            keepAudio.add(m.id)
            usedClips++
            usedBytes += audioLen
        }
    }
    return list.map((m) => (m.voice?.audio && !keepAudio.has(m.id) ? { ...m, voice: undefined } : m))
}
