// Opt-in Gemini Live online speech-to-text driver for preaching verse detection.
// Uses gemini-transcribe-live-1 (outperformed gemini-3.5-transcribe-live in J-mw-130 at lower cost),
// handles goAway + sessionResumption + contextWindowCompression for 2-hour Sunday services,
// and combines interim + final transcriptions with a short stability wait so references fire fast with 0 false hits.

import type { TranscriberSegment, TranscriptionDriver } from "../sttHelper"

export const GEMINI_LIVE_MODEL = "models/gemini-transcribe-live-1"
const DEFAULT_INTERIM_STABLE_MS = 900
const SETUP_TIMEOUT_MS = 15000
const ROLLING_RECONNECT_MS = 8 * 60_000 // rotate cleanly before 10-min WebSocket limit (2 h service)
const MAX_RECONNECTS = 2
const LIVE_WS_BASE = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent"

export interface LiveSocketLike {
    readonly readyState: number
    send(data: string): void
    close(): void
    addEventListener(type: "open" | "message" | "error" | "close", listener: (ev: any) => void): void
}

export interface GeminiLiveOptions {
    apiKey: string
    model?: string
    interimStableMs?: number
    webSocketFactory?: (url: string) => LiveSocketLike
}

const CONT_WORDS = new Set([
    "to",
    "and",
    "through",
    "thru",
    "or",
    "hanggang",
    "at",
    "sa",
    "verse",
    "verses",
    "v",
    "vs",
    "vv",
    "chapter",
    "ch",
    "kabanata",
    "bersikulo",
    "talata",
    "uh",
    "um",
    "ah",
    "eh"
])
const NUM_WORD = /^(\d+[:\-–]?\d*|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|first|second|third|isa|dalawa|tatlo|apat|lima|anim|pito|walo|siyam|sampu)$/i
const REF_CONT_START = /^(\d|chapter\b|ch\.?\b|verse\b|verses\b|v\.?\b|vs\.?\b|kabanata\b|bersikulo\b|talata\b|to\b|and\b|hanggang\b)/i
const NUMBERED_BOOK_PREFIX = /^(1|2|3|1st|2nd|3rd|first|second|third|i|ii|iii)$/i
const COMPLETE_REF_BEFORE_TAIL = /(?:\b\d{1,3}\s*:\s*\d{1,3}|\b(?:chapter|ch\.?|kabanata)\s+\d{1,3}\s+(?:(?:uh|um|ah|verse|verses|v\.?|vs\.?|bersikulo|talata)\s+){0,2}\d{1,3}|\b\d{1,3}\s+(?:verse|verses|v\.?|vs\.?|bersikulo|talata)\s+\d{1,3}|\b[a-z]{3,}\s+\d{1,3}\s+(?:(?:uh|um|ah)\s+)?\d{1,3})(?:\s*(?:[-–]|to|and|through|thru|hanggang)\s*\d{1,3})?[.,;!?]*$/i

// Combines cumulative interimInputTranscription with finalized inputTranscription:
// commits immediately once a complete reference is followed by a non-digit, non-connector word,
// otherwise waits `stableMs` after an interim stops changing so partial digits never false-fire.
export class InterimStabilizer {
    private emittedWords: string[] = []
    private pendingText = ""
    private timer: ReturnType<typeof setTimeout> | null = null

    constructor(
        private stableMs: number,
        private emitSegment: (text: string, utteranceEnd: boolean) => void,
        private emitInterim?: (text: string) => void
    ) {}

    private static normWord(w: string): string {
        return w.toLowerCase().replace(/[^\p{L}\p{N}:'-]/gu, "")
    }

    private static canFastCommit(fullText: string): boolean {
        const words = fullText.trim().split(/\s+/).filter(Boolean)
        if (words.length < 3) return false
        const last = InterimStabilizer.normWord(words[words.length - 1])
        if (!last || NUM_WORD.test(last) || CONT_WORDS.has(last)) return false
        const prefix = words.slice(0, -1).join(" ")
        return COMPLETE_REF_BEFORE_TAIL.test(prefix)
    }

    private unseenDelta(fullText: string): string {
        const cur = fullText.trim().split(/\s+/).filter(Boolean)
        if (!cur.length) return ""
        let common = 0
        while (common < this.emittedWords.length && common < cur.length && InterimStabilizer.normWord(this.emittedWords[common]) === InterimStabilizer.normWord(cur[common])) {
            common++
        }
        const delta = cur.slice(common)
        if (!delta.length) return ""
        // Keep lookback if the new tail starts with digits/chapter/verse, or if the prior word was a numbered-book prefix ("1" before "John 3:16").
        const prevWord = common > 0 ? InterimStabilizer.normWord(this.emittedWords[common - 1]) : ""
        const needLookback = common > 0 && (REF_CONT_START.test(delta[0]) || NUMBERED_BOOK_PREFIX.test(prevWord))
        const startIdx = needLookback ? Math.max(0, common - 6) : common
        this.emittedWords = cur
        return cur.slice(startIdx).join(" ")
    }

    onInterim(text: string) {
        const clean = String(text || "").trim()
        if (!clean) return
        this.emitInterim?.(clean)
        if (clean === this.pendingText) return
        this.pendingText = clean
        this.clearTimer()
        if (this.stableMs <= 0 || InterimStabilizer.canFastCommit(clean)) {
            const delta = this.unseenDelta(clean)
            if (delta) this.emitSegment(delta, false)
            this.pendingText = ""
            return
        }
        this.timer = setTimeout(() => {
            this.timer = null
            const delta = this.unseenDelta(this.pendingText)
            if (delta) this.emitSegment(delta, false)
        }, this.stableMs)
    }

    onFinal(text: string) {
        this.clearTimer()
        const clean = String(text || "").trim()
        if (clean) {
            const delta = this.unseenDelta(clean)
            if (delta) this.emitSegment(delta, true)
        }
        this.emittedWords = []
        this.pendingText = ""
        this.emitInterim?.("")
    }

    clearTimer() {
        if (this.timer) {
            clearTimeout(this.timer)
            this.timer = null
        }
    }

    reset() {
        this.clearTimer()
        this.emittedWords = []
        this.pendingText = ""
    }
}

export class GeminiLiveTranscriber implements TranscriptionDriver {
    private ws: LiveSocketLike | null = null
    private stopped = false
    private startedAt = 0
    private resumptionHandle = ""
    private reconnecting = false
    private reconnectCount = 0
    private rollingTimer: ReturnType<typeof setInterval> | null = null
    private stabilizer: InterimStabilizer

    constructor(
        private options: GeminiLiveOptions,
        private onSegment: (segment: TranscriberSegment) => void,
        private onError: (message: string) => void,
        private onInterim?: (text: string) => void
    ) {
        this.stabilizer = new InterimStabilizer(
            options.interimStableMs ?? DEFAULT_INTERIM_STABLE_MS,
            (text, utteranceEnd) => {
                const nowMs = Math.max(0, Date.now() - this.startedAt)
                this.onSegment({ text, startMs: nowMs, endMs: nowMs, settled: true, utteranceEnd })
            },
            this.onInterim
        )
    }

    private redact(msg: string): string {
        const key = this.options.apiKey
        return key ? String(msg || "").split(key).join("[REDACTED]") : String(msg || "")
    }

    getResumptionHandle(): string {
        return this.resumptionHandle
    }

    async start(): Promise<void> {
        if (!this.options.apiKey?.trim()) throw new Error("Gemini API key is not configured.")
        this.stopped = false
        this.startedAt = Date.now()
        this.reconnectCount = 0
        this.ws = await this.openSocket()
        this.rollingTimer = setInterval(() => {
            if (this.ws && !this.stopped) void this.reconnectForGoAway(this.ws)
        }, ROLLING_RECONNECT_MS)
    }

    async stop(): Promise<void> {
        this.stopped = true
        if (this.rollingTimer) {
            clearInterval(this.rollingTimer)
            this.rollingTimer = null
        }
        this.stabilizer.reset()
        const active = this.ws
        this.ws = null
        if (active) {
            try {
                active.close()
            } catch {}
        }
    }

    pushAudio(buffer: Uint8Array): void {
        if (this.stopped || !this.ws || this.ws.readyState !== 1 || !buffer?.byteLength) return
        try {
            const b64 = Buffer.from(buffer.buffer, buffer.byteOffset, buffer.byteLength).toString("base64")
            this.ws.send(
                JSON.stringify({
                    realtimeInput: {
                        audio: { data: b64, mimeType: "audio/pcm;rate=16000" }
                    }
                })
            )
        } catch (err: any) {
            void this.handleDisconnect(this.redact(err?.message || "Audio send failed"))
        }
    }

    private openSocket(): Promise<LiveSocketLike> {
        const url = `${LIVE_WS_BASE}?key=${encodeURIComponent(this.options.apiKey.trim())}`
        const factory = this.options.webSocketFactory || ((u: string) => new (globalThis as any).WebSocket(u) as LiveSocketLike)
        const model = this.options.model || GEMINI_LIVE_MODEL

        return new Promise((resolve, reject) => {
            let ready = false
            const sock = factory(url)
            const timer = setTimeout(() => {
                try {
                    sock.close()
                } catch {}
                reject(new Error("Gemini Live connection timed out."))
            }, SETUP_TIMEOUT_MS)

            sock.addEventListener("open", () => {
                // Note: omit contextWindowCompression — gemini-transcribe-live-1 aborts with WS 1008 when compression triggers (~100s)
                const setup: Record<string, any> = {
                    model,
                    generationConfig: { responseModalities: ["TEXT"] },
                    inputAudioTranscription: {},
                    ...(this.resumptionHandle ? { sessionResumption: { handle: this.resumptionHandle } } : {})
                }
                sock.send(JSON.stringify({ setup }))
            })

            sock.addEventListener("message", async (ev: any) => {
                try {
                    const txt = typeof ev?.data === "string" ? ev.data : Buffer.from(await ev.data.arrayBuffer()).toString("utf8")
                    const msg = JSON.parse(txt)
                    if (msg.setupComplete) {
                        ready = true
                        clearTimeout(timer)
                        this.reconnectCount = 0
                        resolve(sock)
                        return
                    }
                    if (msg.sessionResumptionUpdate?.newHandle) {
                        this.resumptionHandle = String(msg.sessionResumptionUpdate.newHandle)
                    }
                    if (msg.goAway) {
                        // Proactive seamless reconnect before 10-min WebSocket limit closes the socket
                        void this.reconnectForGoAway(sock)
                    }
                    const sc = msg.serverContent
                    if (sc?.interimInputTranscription?.text) {
                        this.stabilizer.onInterim(sc.interimInputTranscription.text)
                    }
                    if (sc?.inputTranscription?.text) {
                        this.stabilizer.onFinal(sc.inputTranscription.text)
                    }
                    if (msg.error) {
                        const errText = this.redact(msg.error?.message || JSON.stringify(msg.error))
                        if (!ready) {
                            clearTimeout(timer)
                            reject(new Error(errText))
                        } else {
                            void this.handleDisconnect(errText)
                        }
                    }
                } catch {}
            })

            sock.addEventListener("error", (ev: any) => {
                const errMsg = this.redact(ev?.message || "Gemini Live network error")
                if (!ready) {
                    clearTimeout(timer)
                    reject(new Error(errMsg))
                } else if (sock === this.ws) {
                    void this.handleDisconnect(errMsg)
                }
            })

            sock.addEventListener("close", (ev: any) => {
                const reason = this.redact(ev?.reason || `closed (${ev?.code || 0})`)
                if (!ready) {
                    clearTimeout(timer)
                    reject(new Error(`Gemini Live ${reason}`))
                } else if (!this.stopped && sock === this.ws) {
                    void this.handleDisconnect(`Gemini Live ${reason}`)
                }
            })
        })
    }

    private async reconnectForGoAway(oldSock: LiveSocketLike) {
        if (this.stopped || this.reconnecting) return
        this.reconnecting = true
        try {
            const fresh = await this.openSocket()
            if (this.stopped) {
                fresh.close()
                return
            }
            this.ws = fresh
            try {
                oldSock.close()
            } catch {}
        } catch (err: any) {
            await this.handleDisconnect(this.redact(err?.message || "Reconnect on goAway failed"))
        } finally {
            this.reconnecting = false
        }
    }

    private async handleDisconnect(reason: string) {
        if (this.stopped || this.reconnecting) return
        if (this.reconnectCount >= MAX_RECONNECTS) {
            this.stopped = true
            this.ws = null
            this.stabilizer.reset()
            this.onError(this.redact(reason))
            return
        }
        this.reconnecting = true
        this.reconnectCount++
        const prev = this.ws
        this.ws = null
        try {
            prev?.close()
        } catch {}
        try {
            const fresh = await this.openSocket()
            if (this.stopped) {
                fresh.close()
                return
            }
            this.ws = fresh
        } catch (err: any) {
            this.reconnecting = false
            await this.handleDisconnect(this.redact(err?.message || reason))
            return
        }
        this.reconnecting = false
    }
}
