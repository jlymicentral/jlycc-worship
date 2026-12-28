import fs from "node:fs"
import path from "node:path"
import { describe, expect, it, vi } from "vitest"
import { createAutopilot, toDetectFn } from "../../../../frontend/components/drawer/bible/autopilotCore"
import { detectProgressiveHint, detectReferences } from "../../../../frontend/components/drawer/bible/listenDetector"
import { GEMINI_LIVE_MODEL, GeminiLiveTranscriber, InterimStabilizer, type LiveSocketLike } from "./GeminiLiveTranscriber"

class FakeLiveSocket implements LiveSocketLike {
    readyState = 1
    sent: string[] = []
    closed = false
    private listeners: Record<string, ((ev: any) => void)[]> = {}

    addEventListener(type: "open" | "message" | "error" | "close", listener: (ev: any) => void) {
        ;(this.listeners[type] ||= []).push(listener)
    }
    send(data: string) {
        this.sent.push(data)
    }
    close() {
        this.closed = true
        this.readyState = 3
        this.emit("close", { code: 1000, reason: "normal" })
    }
    emit(type: string, ev: any = {}) {
        for (const fn of this.listeners[type] || []) fn(ev)
    }
}

describe("GeminiLiveTranscriber & listenDetector 512 fixes", () => {
    it("InterimStabilizer waits for stability before emitting (prevents Luke 6 -> Luke 6:38 false fire) and dedupes final", async () => {
        vi.useFakeTimers()
        try {
            const emitted: { text: string; end: boolean }[] = []
            const stab = new InterimStabilizer(1000, (text, end) => emitted.push({ text, end }))

            stab.onInterim("Okay Luke 6")
            vi.advanceTimersByTime(400)
            expect(emitted).toEqual([]) // still changing, must not fire early

            stab.onInterim("Okay Luke 6:38")
            vi.advanceTimersByTime(1000)
            expect(emitted).toEqual([{ text: "Okay Luke 6:38", end: false }])

            // Final arrives with same prefix + extra trailing words -> only unseen tail emitted
            stab.onFinal("Okay Luke 6:38 give and it shall be given")
            expect(emitted).toEqual([
                { text: "Okay Luke 6:38", end: false },
                { text: "give and it shall be given", end: true }
            ])
        } finally {
            vi.useRealTimers()
        }
    })

    it("InterimStabilizer fast-commits immediately when a complete ref is followed by a non-digit word and preserves book context across pauses", () => {
        vi.useFakeTimers()
        try {
            const emitted: string[] = []
            const stab = new InterimStabilizer(900, (text) => emitted.push(text))

            // Partial ref or range connector must NOT fast-commit
            stab.onInterim("Okay Luke 6")
            expect(emitted).toEqual([])
            stab.onInterim("Okay Luke 6:38 to")
            expect(emitted).toEqual([])

            // Non-digit, non-connector word after complete ref -> immediate 0 ms commit
            stab.onInterim("Okay Luke 6:38 Okay")
            expect(emitted).toEqual(["Okay Luke 6:38 Okay"])

            // Mid-reference pause: book emitted first, then verse arrives -> lookback keeps book name
            stab.onFinal("Okay Luke 6:38 Okay")
            emitted.length = 0
            stab.onInterim("Basahin po natin Mark 11")
            vi.advanceTimersByTime(900)
            expect(emitted).toEqual(["Basahin po natin Mark 11"])

            stab.onInterim("Basahin po natin Mark 11:23 Yes")
            expect(emitted).toHaveLength(2)
            expect(detectReferences(emitted[1]).top?.reference).toBe("Mark 11:23")

            // Pause right after "1" before "John chapter 3 verse 16 to 17" must NOT drop "1" -> John 3:16
            stab.onFinal("Basahin po natin Mark 11:23 Yes")
            emitted.length = 0
            stab.onInterim("Let's read 1")
            vi.advanceTimersByTime(900)
            stab.onInterim("Let's read 1 John chapter 3 verse 16 to 17 amen")
            expect(detectReferences(emitted[emitted.length - 1]).top?.reference).toBe("1 John 3:16-17")
        } finally {
            vi.useRealTimers()
        }
    })

    it("GeminiLiveTranscriber uses gemini-transcribe-live-1, handles goAway + sessionResumption, and redacts API key on error", async () => {
        expect(GEMINI_LIVE_MODEL).toBe("models/gemini-transcribe-live-1")
        const sockets: FakeLiveSocket[] = []
        const segments: string[] = []
        const errors: string[] = []
        const secretKey = "AIzaSy-TEST-SECRET-NEVER-LOG"

        const driver = new GeminiLiveTranscriber(
            {
                apiKey: secretKey,
                interimStableMs: 0,
                webSocketFactory: () => {
                    const s = new FakeLiveSocket()
                    sockets.push(s)
                    queueMicrotask(() => {
                        s.emit("open")
                        s.emit("message", { data: JSON.stringify({ setupComplete: {} }) })
                    })
                    return s
                }
            },
            (seg) => segments.push(seg.text),
            (err) => errors.push(err)
        )

        await driver.start()
        expect(sockets).toHaveLength(1)
        const firstSetup = JSON.parse(sockets[0].sent[0]).setup
        expect(firstSetup.model).toBe("models/gemini-transcribe-live-1")
        expect(firstSetup.contextWindowCompression).toBeUndefined()

        // Server sends session resumption handle + goAway -> must reconnect with handle
        sockets[0].emit("message", { data: JSON.stringify({ sessionResumptionUpdate: { newHandle: "resume-handle-abc" } }) })
        expect(driver.getResumptionHandle()).toBe("resume-handle-abc")

        sockets[0].emit("message", { data: JSON.stringify({ goAway: { timeLeft: "55s" } }) })
        await new Promise((r) => setTimeout(r, 20))
        expect(sockets).toHaveLength(2)
        expect(sockets[0].closed).toBe(true)
        const secondSetup = JSON.parse(sockets[1].sent[0]).setup
        expect(secondSetup.sessionResumption).toEqual({ handle: "resume-handle-abc" })

        // Audio streams over new socket and final transcription arrives cleanly
        driver.pushAudio(new Uint8Array(3200))
        expect(sockets[1].sent.length).toBeGreaterThanOrEqual(2)
        sockets[1].emit("message", { data: JSON.stringify({ serverContent: { inputTranscription: { text: "Romans 8:28" } } }) })
        expect(segments).toEqual(["Romans 8:28"])

        await driver.stop()
        expect(errors).toEqual([])
    })

    it("GeminiLiveTranscriber redacts API key in error callback when reconnects exhaust", async () => {
        const secretKey = "AIzaSy-SUPER-SECRET-KEY-999"
        const errors: string[] = []
        let count = 0
        const driver = new GeminiLiveTranscriber(
            {
                apiKey: secretKey,
                webSocketFactory: () => {
                    const s = new FakeLiveSocket()
                    count++
                    queueMicrotask(() => {
                        if (count === 1) {
                            s.emit("open")
                            s.emit("message", { data: JSON.stringify({ setupComplete: {} }) })
                        } else {
                            s.emit("error", { message: `connect failed for ${secretKey}` })
                        }
                    })
                    return s
                }
            },
            () => {},
            (err) => errors.push(err)
        )

        await driver.start()
        // Drop active socket -> retries fail -> onError fires with key redacted
        ;(driver as any).ws.emit("error", { message: `lost socket ${secretKey}` })
        await new Promise((r) => setTimeout(r, 40))
        expect(errors).toHaveLength(1)
        expect(errors[0]).not.toContain(secretKey)
        expect(errors[0]).toContain("[REDACTED]")
    })

    it("preload.ts filters AI_STT_SET_KEY so API key is never logged", () => {
        const preload = fs.readFileSync(path.resolve(__dirname, "../../../preload.ts"), "utf8")
        expect(preload).toMatch(/filteredChannelsData[\s\S]*"AI_STT_SET_KEY"/)
    })

    it("listenDetector fixes: filler words between chapter & verse, Romance->Romans homophone, dropped chapter digit never false-fires", () => {
        // Filler words between chapter & verse
        const mark = detectReferences("Basahin po natin Mark 11 uh 23")
        expect(mark.detected).toBe(true)
        expect(mark.top?.reference).toBe("Mark 11:23")

        const luke = detectReferences("Okay Luke 6 um 38")
        expect(luke.detected).toBe(true)
        expect(luke.top?.reference).toBe("Luke 6:38")

        // Homophone "Romance" -> Romans when followed by chapter/verse, never on plain "romance"
        const rom = detectReferences("Romance chapter 1 verse 17")
        expect(rom.detected).toBe(true)
        expect(rom.top?.reference).toBe("Romans 1:17")
        expect(detectReferences("this is a romance story with no verses").detected).toBe(false)

        // Dropped chapter digit must NOT misparse verse 6 as chapter 6
        const dropped = detectReferences("Okay it's in Colossians chapter Verse 6 to 7")
        expect(dropped.detected).toBe(false)

        // Chapter-only stays endVerse === null (never auto-shown by autopilot)
        const chOnly = detectReferences("even in Luke chapter 18 God has a question")
        expect(chOnly.top?.endVerse ?? null).toBeNull()
    })

    it("ADDENDUM 6: progressive book->chapter->verse lookup (book muna lagi) and Bible priority over song following", () => {
        // Book alone -> immediate preview hint
        const h1 = detectProgressiveHint("Let's turn to Philippians")
        expect(h1?.book).toBe("Philippians")
        expect(h1?.chapter).toBeNull()
        expect(h1?.label).toBe("Philippians")

        // Book + chapter -> narrows to chapter
        const h2 = detectProgressiveHint("Let's turn to Philippians chapter 4")
        expect(h2?.label).toBe("Philippians 4")
        expect(h2?.verse).toBeNull()

        // Book + chapter + verse -> narrows to verse
        const h3 = detectProgressiveHint("Let's turn to Philippians chapter 4 verse 19")
        expect(h3?.label).toBe("Philippians 4:19")

        // Ambiguous word without cue/number does not trigger false book hint
        expect(detectProgressiveHint("we watched a romance movie yesterday")).toBeNull()

        // Bible detection has priority over song following in autopilotCore
        const brain = createAutopilot({ detect: toDetectFn(detectReferences) })
        brain.setSongs([{ id: "s1", name: "Test Song", slides: ["For God so loved the world Romans 8:28"] }])
        const evs = brain.ingest("For God so loved the world Romans 8:28", 10)
        expect(evs).toHaveLength(1)
        expect(evs[0].kind).toBe("verse")
    })
})
