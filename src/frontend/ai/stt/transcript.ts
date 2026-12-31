import { get } from "svelte/store"
import { ai, sttTranscript } from "../../stores"
import { newToast } from "../../utils/common"
import { autopilotIngest, autopilotPeek } from "../../components/drawer/bible/autopilot"
import { recordLiveTranscript } from "../../components/drawer/bible/liveSermon"
import { AiManager } from "../manager/AiManager"

type TranscriptPart = {
    text: string
    interim?: boolean

    startMs?: number
    endMs?: number

    language?: string
    music?: boolean
    utteranceEnd?: boolean
    confidence?: number
    glue?: boolean
    settled?: boolean
}

interface PushedWord {
    words: number
    confidence?: number
}

export class Transcript {
    private static readonly MAX_TRANSCRIPT_CHARS = 10000

    static push(part: TranscriptPart) {
        // autopilot reads finished lines even when the AI assistant itself is off
        // the engine marks words it committed after a silence; an injected line has no timing and is complete
        if (part.interim) {
            autopilotPeek(part.text)
            recordLiveTranscript(part.text, true)
        } else if (part.text?.trim()) {
            autopilotIngest(part.text, undefined, { settled: !!(part.settled || part.utteranceEnd) || part.startMs === undefined, glue: part.glue })
            recordLiveTranscript(part.text, false, Date.now(), part.glue)
        }

        if (!get(ai).enabled) return

        const textPart = part.text.trim()

        sttTranscript.update((t) => {
            if (part.interim) return { ...t, unprocessed: textPart }

            const wordCount = part.glue ? 0 : textPart.split(/\s+/).filter(Boolean).length
            this.pushed = [...this.pushed, { words: wordCount, confidence: part.confidence }].slice(-40)

            const separator = t.finalized && !part.glue ? " " : ""
            const finalized = (t.finalized + separator + textPart).slice(-this.MAX_TRANSCRIPT_CHARS)

            return { finalized, unprocessed: "" }
        })

        // search only once a sentence is finished or the speaker pauses, never per fragment
        // the engine marks words it committed after a silence; an injected line has no timing and is complete
        const complete = part.settled || part.utteranceEnd || part.startMs === undefined || /[.!?]["')\]]?$/.test(textPart)
        if (!part.interim && complete) void this.processPendingChunk()
    }

    static copy() {
        const text = get(sttTranscript).finalized
        if (!text) return

        navigator.clipboard.writeText(text)
        newToast("actions.copied")
    }

    private static searching = false
    private static searchAgain = false

    // one search at a time: what arrives meanwhile is searched once, as the newest chunk
    private static async processPendingChunk() {
        if (this.searching) {
            this.searchAgain = true
            return
        }

        this.searching = true
        try {
            do {
                this.searchAgain = false
                const chunk = this.getTranscriptChunk()
                if (chunk.newWordsCount) await AiManager.processSTTChunk(chunk)
            } while (this.searchAgain)
        } catch (err) {
            console.error("Scripture search failed:", err)
        } finally {
            this.searching = false
        }
    }

    private static readonly OVERLAP_WORDS = 8
    private static readonly MAX_CHUNK_WORDS = 120

    private static lastSentWords: string[] = []
    private static pushed: PushedWord[] = []

    private static confidenceOfLast(wordCount: number): number | undefined {
        let sum = 0
        let words = 0
        let covered = 0

        for (let i = this.pushed.length - 1; i >= 0 && covered < wordCount; i--) {
            const push = this.pushed[i]
            if (push.confidence !== undefined && push.words) {
                sum += push.confidence * push.words
                words += push.words
            }
            covered += push.words
        }

        return words ? Math.round(sum / words) : undefined
    }

    private static getTranscriptChunk() {
        const { finalized = "", unprocessed = "" } = get(sttTranscript)
        const combined = `${finalized} ${unprocessed}`.trim()
        if (!combined) return this.resetState()

        let words = combined.split(/\s+/).filter(Boolean)
        if (!words.length) return this.resetState()

        if (words.length > this.MAX_CHUNK_WORDS) words = words.slice(-this.MAX_CHUNK_WORDS)

        const startIdx = this.calculateStartIndex(words)
        const newWordsCount = words.length - startIdx
        const chunkStartIdx = Math.max(0, startIdx - this.OVERLAP_WORDS)

        this.lastSentWords = words

        return {
            chunkWithOverlap: words.slice(chunkStartIdx).join(" "),
            newWordsCount,
            confidence: this.confidenceOfLast(newWordsCount)
        }
    }

    private static resetState() {
        this.lastSentWords = []
        this.pushed = []
        return { chunkWithOverlap: "", newWordsCount: 0 }
    }

    private static calculateStartIndex(words: string[]): number {
        if (!this.lastSentWords.length) return 0

        const last = this.lastSentWords.map((w) => w.toLowerCase())
        const curr = words.map((w) => w.toLowerCase())

        // 1. Direct prefix match
        let prefixCount = 0
        while (prefixCount < last.length && prefixCount < curr.length && last[prefixCount] === curr[prefixCount]) {
            prefixCount++
        }
        if (prefixCount > 0 && prefixCount >= last.length - 3) return prefixCount

        // 2. Seam match
        const maxSeam = Math.min(last.length, curr.length, 30)
        for (let seam = maxSeam; seam >= 3; seam--) {
            const tail = last.slice(-seam)
            const head = curr.slice(0, seam)
            if (tail.every((w, idx) => w === head[idx])) return seam
        }

        return 0
    }
}
