import type { SttEngineOptions } from "../../../types/ai/AiSettings"
import { ToMain } from "../../../types/IPC/ToMain"
import { sendToMain } from "../../IPC/main"
import { LocalModelManager } from "../setup/LocalModelManager"
import { getGeminiSttKey } from "../setup/aiKeys"
import { GeminiLiveTranscriber } from "./models/GeminiLiveTranscriber"
import { NemotronTranscriber } from "./models/NemotronTranscriber"
import type { TranscriberSegment } from "./sttHelper"

type SttEngine = NemotronTranscriber | GeminiLiveTranscriber
type SegmentListener = (segment: TranscriberSegment) => void

const sanitizeError = (msg: string) => msg.replace(/\s+/g, " ").trim().slice(0, 200)

export class SpeechToText {
    static transcriberEngine: SttEngine | null = null
    // ADDENDUM 5: optional parallel offline Nemotron engine running alongside Gemini Live so whichever is first and certain wins
    private static parallelFallbackEngine: NemotronTranscriber | null = null
    static sessionToken = 0
    private static activeEngineName = "nemotron"
    private static lastOptions: SttEngineOptions = {}
    private static segmentListeners = new Set<SegmentListener>()

    static async listen(engine: string, options: SttEngineOptions): Promise<{ started: boolean; error?: string }> {
        await this.stopInternal(false)
        const token = ++this.sessionToken
        this.lastOptions = { ...options }

        const created = await this.createEngine(engine, options)
        if ("error" in created) {
            if (engine === "gemini-live") return this.fallbackToNemotron(token, options, created.error)
            return { started: false, error: created.error }
        }

        if (token !== this.sessionToken) {
            created.transcriber.stop()
            return { started: false }
        }

        this.transcriberEngine = created.transcriber
        this.activeEngineName = engine

        try {
            await this.transcriberEngine.start()
        } catch (err) {
            console.error("STT start failed:", err)
            if (token === this.sessionToken) this.stopInternal(false)
            const msg = sanitizeError(String((err as Error)?.message || err))
            if (engine === "gemini-live") return this.fallbackToNemotron(token, options, msg)
            return { started: false, error: msg }
        }

        if (token !== this.sessionToken) return { started: false }

        // ADDENDUM 5: When Gemini Live is enabled, also run offline Nemotron in parallel (best-effort)
        // so whichever engine detects a certain verse first wins, and offline keeps running if Gemini drops.
        if (engine === "gemini-live") {
            const local = await this.createEngine("nemotron", options)
            if (!("error" in local) && token === this.sessionToken) {
                try {
                    await local.transcriber.start()
                    if (token === this.sessionToken) this.parallelFallbackEngine = local.transcriber as NemotronTranscriber
                    else await local.transcriber.stop()
                } catch {}
            }
        }

        sendToMain(ToMain.AI_STATUS, { state: "listening" })
        return { started: true }
    }

    private static async fallbackToNemotron(token: number, options: SttEngineOptions, reason: string): Promise<{ started: boolean; error?: string }> {
        console.warn("Gemini Live STT unavailable, falling back to offline Nemotron:", sanitizeError(reason))
        if (this.parallelFallbackEngine) {
            this.transcriberEngine = this.parallelFallbackEngine
            this.parallelFallbackEngine = null
            this.activeEngineName = "nemotron"
            sendToMain(ToMain.AI_STATUS, { state: "listening", message: "Gemini Live unavailable — using offline Nemotron" })
            return { started: true }
        }
        const local = await this.createEngine("nemotron", options)
        if ("error" in local) return { started: false, error: `${sanitizeError(reason)} (offline fallback unavailable: ${local.error})` }
        if (token !== this.sessionToken) {
            local.transcriber.stop()
            return { started: false }
        }
        this.transcriberEngine = local.transcriber
        this.activeEngineName = "nemotron"
        try {
            await this.transcriberEngine.start()
        } catch (err) {
            if (token === this.sessionToken) this.stopInternal(false)
            return { started: false, error: sanitizeError(String((err as Error)?.message || err)) }
        }
        if (token !== this.sessionToken) return { started: false }
        sendToMain(ToMain.AI_STATUS, { state: "listening", message: "Gemini Live unavailable — using offline Nemotron" })
        return { started: true }
    }

    static stop() {
        this.stopInternal(true)
    }

    private static async stopInternal(emitStatus: boolean) {
        this.sessionToken++
        const active = this.transcriberEngine
        const parallel = this.parallelFallbackEngine
        this.transcriberEngine = null
        this.parallelFallbackEngine = null
        if (!active && !parallel) return

        for (const eng of [active, parallel]) {
            if (!eng) continue
            try {
                await eng.stop()
            } catch (err) {
                console.error("Error stopping STT engine:", err)
            }
        }

        sendToMain(ToMain.AI_TRANSCRIPT, { text: "", interim: true })
        if (emitStatus) sendToMain(ToMain.AI_STATUS, { state: "stopped" })
    }

    static pushAudio(buffer: Uint8Array) {
        this.transcriberEngine?.pushAudio(buffer)
        this.parallelFallbackEngine?.pushAudio(buffer)
    }

    private static async createEngine(engine: string, options: SttEngineOptions): Promise<{ transcriber: SttEngine } | { error: string }> {
        if (engine === "nemotron") {
            const status = await LocalModelManager.getStatus("nemotron")
            if (!status.ready) return { error: status.error || "Nemotron could not be initialized" }
            return { transcriber: new NemotronTranscriber({ ...options }, this.onSegment, this.onError, this.onInterim) }
        }

        if (engine === "gemini-live") {
            const apiKey = getGeminiSttKey()
            if (!apiKey) return { error: "No Gemini Live API key saved" }
            return { transcriber: new GeminiLiveTranscriber({ apiKey, model: options.model }, this.onSegment, this.onError, this.onInterim) }
        }

        console.error(`Unknown STT engine: ${engine}`)
        return { error: "Unknown STT engine" }
    }

    static addSegmentListener = (listener: SegmentListener) => this.segmentListeners.add(listener)
    static removeSegmentListener = (listener: SegmentListener) => this.segmentListeners.delete(listener)

    private static onSegment = (segment: TranscriberSegment) => {
        sendToMain(ToMain.AI_TRANSCRIPT, segment)
        this.segmentListeners.forEach((listener) => listener(segment))
    }

    private static onInterim = (text: string) => {
        sendToMain(ToMain.AI_TRANSCRIPT, { text, interim: true })
    }

    private static onError = (message: string) => {
        console.error("STT error:", message)
        if (this.activeEngineName === "gemini-live") {
            const token = this.sessionToken
            const failed = this.transcriberEngine
            this.transcriberEngine = null
            void (async () => {
                if (failed) {
                    try {
                        await failed.stop()
                    } catch {}
                }
                if (token !== this.sessionToken) return
                await this.fallbackToNemotron(token, this.lastOptions, message)
            })()
            return
        }
        this.stopInternal(false)
        sendToMain(ToMain.AI_STATUS, { state: "error", message: sanitizeError(message) })
    }
}
