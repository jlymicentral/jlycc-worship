import { describe, expect, it } from "vitest"
import { editLine, formatTime, lyricLines, lyricsAt, nudge, parseTimedText, replaceLines, shiftLines, tapLine } from "./timedLyrics"

const plain = { name: "Intro", time: 3 }

describe("timed lyrics", () => {
    const markers = tapLine(tapLine([plain], 5.04, "first line"), 9.26, "second line")

    it("taps lines with tenths of a second and keeps old markers", () => {
        expect(markers.map((a) => [a.time, a.text])).toEqual([
            [3, undefined],
            [5, "first line"],
            [9.3, "second line"]
        ])
        expect(lyricLines("[Verse]\n first line \n\nsecond line")).toEqual(["first line", "second line"])
    })

    it("shows the right line after any seek, ignoring plain markers", () => {
        expect(lyricsAt(markers, 4.9)).toBe("")
        expect(lyricsAt(markers, 5)).toBe("first line")
        expect(lyricsAt(markers, 100)).toBe("second line")
        expect(lyricsAt(markers, 7)).toBe("first line")
        expect(lyricsAt([plain], 10)).toBe("")
    })

    it("nudges one line and shifts all lines, not the plain markers", () => {
        expect(nudge(markers, 1, -0.2)[1].time).toBe(4.8)
        expect(shiftLines(markers, 0.2).map((a) => a.time)).toEqual([3, 5.2, 9.5])
        expect(editLine(markers, 1, "changed")[1]).toMatchObject({ text: "changed", name: "changed" })
    })

    it("imports srt and vtt and clears between cues", () => {
        const srt = "1\n00:00:01,500 --> 00:00:03,000\n<i>Hello</i>\nworld\n\n2\n00:00:04,000 --> 00:00:05,000\nAgain"
        const vtt = "WEBVTT\n\n00:01.500 --> 00:03.000 position:50%\nHello\nworld\n\n00:04.000 --> 00:05.000\nAgain"
        expect(parseTimedText(vtt)).toEqual(parseTimedText(srt))
        const lines = replaceLines(markers, parseTimedText(srt))
        expect(lines.map((a) => a.time)).toEqual([1.5, 3, 4])
        expect(lyricsAt(lines, 2)).toBe("Hello\nworld")
        expect(lyricsAt(lines, 3.5)).toBe("")
        expect(formatTime(65.25)).toBe("1:05.3")
    })
})
