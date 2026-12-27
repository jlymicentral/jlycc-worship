import { describe, expect, it } from "vitest"
import { get } from "svelte/store"
import { chordToNashville, extractSongKey, formatMusicianText, formatSlideWithChords, transposeKeyName } from "../../../utils/bandNashville"
import { bandState, filterSecondCueOutputs, getBlockedProgramDeviceIds, handleCueDeviceDisconnected, isValidSecondCueOutput, keyFrequency, PAD_KEYS, playSectionCue, startCueClick } from "./bandEngine"

describe("Band Mode: musician chords / lyrics / Nashville / capo", () => {
    const sample = "[G]Amazing [C]grace how [G/B]sweet the [D]sound [Em7]that saved"

    it("strips chords cleanly in lyrics mode", () => {
        expect(formatMusicianText(sample, { mode: "lyrics", songKey: "G" })).toBe("Amazing grace how sweet the sound that saved")
    })

    it("transposes and applies per-phone capo offset in chords mode", () => {
        // Transpose +2 (G -> A), Capo 2 -> net 0 (plays G shapes!)
        expect(formatMusicianText(sample, { mode: "chords", songKey: "G", transpose: 2, capo: 2 })).toBe(
            "[G]Amazing [C]grace how [G/B]sweet the [D]sound [Em7]that saved"
        )
        // Transpose +2 (G -> A), Capo 0 -> A, D, A/C#, E, F#m7
        expect(formatMusicianText(sample, { mode: "chords", songKey: "G", transpose: 2, capo: 0 })).toBe(
            "[A]Amazing [D]grace how [A/C#]sweet the [E]sound [F#m7]that saved"
        )
    })

    it("converts chords and slash chords to Nashville numbers", () => {
        expect(chordToNashville("G", "G")).toBe("1")
        expect(chordToNashville("C", "G")).toBe("4")
        expect(chordToNashville("D", "G")).toBe("5")
        expect(chordToNashville("Em7", "G")).toBe("6m7")
        expect(chordToNashville("G/B", "G")).toBe("1/3")
        expect(formatMusicianText(sample, { mode: "nashville", songKey: "G" })).toBe(
            "[1]Amazing [4]grace how [1/3]sweet the [5]sound [6m7]that saved"
        )
        // Transposing key keeps Nashville degrees invariant
        expect(formatMusicianText(sample, { mode: "nashville", songKey: "G", transpose: 3 })).toBe(
            "[1]Amazing [4]grace how [1/3]sweet the [5]sound [6m7]that saved"
        )
    })

    it("transposes key names cleanly", () => {
        expect(transposeKeyName("G", 2)).toBe("A")
        expect(transposeKeyName("Em", 2)).toBe("F#m")
        expect(transposeKeyName("G", -2)).toBe("F")
    })
})

describe("Band Mode: isolated second-output click/cues and pad frequencies", () => {
    it("refuses default, empty, or program audio outputs for click and cues", () => {
        expect(isValidSecondCueOutput("")).toBe(false)
        expect(isValidSecondCueOutput("default")).toBe(false)
        expect(isValidSecondCueOutput("communications")).toBe(false)
        expect(isValidSecondCueOutput("none")).toBe(false)
        expect(isValidSecondCueOutput("dev-main", "dev-main")).toBe(false)
        expect(isValidSecondCueOutput("usb-headphones-2", "dev-main")).toBe(true)
    })

    it("keeps click and voice cues strictly OFF when no second output is selected", async () => {
        expect(await startCueClick(120, 4)).toBe(false)
        expect(await playSectionCue("Chorus")).toBe(false)
    })

    it("provides valid ascending drone frequencies for all 12 pad keys", () => {
        expect(PAD_KEYS).toHaveLength(12)
        const freqs = PAD_KEYS.map((k) => keyFrequency(k))
        for (let i = 1; i < freqs.length; i++) {
            expect(freqs[i]).toBeGreaterThan(freqs[i - 1])
        }
        expect(keyFrequency("Gb")).toBe(keyFrequency("F#"))
    })

    it("110-H1: blocks the real device behind default (shared groupId) and any routed program output", () => {
        const devices = [
            { kind: "audiooutput", deviceId: "default", groupId: "grp-pa", label: "Default" },
            { kind: "audiooutput", deviceId: "pa-real-id", groupId: "grp-pa", label: "PA Speakers" },
            { kind: "audiooutput", deviceId: "stream-bus", groupId: "grp-stream", label: "Stream Bus" },
            { kind: "audiooutput", deviceId: "usb-iem", groupId: "grp-iem", label: "USB IEM" }
        ]
        const blocked = getBlockedProgramDeviceIds(devices, ["stream-bus"])
        expect(isValidSecondCueOutput("pa-real-id", blocked)).toBe(false)
        expect(isValidSecondCueOutput("stream-bus", blocked)).toBe(false)
        expect(isValidSecondCueOutput("usb-iem", blocked)).toBe(true)
        expect(filterSecondCueOutputs(devices, ["stream-bus"])).toEqual([{ deviceId: "usb-iem", label: "USB IEM" }])
    })

    it("110-C1: unplug/disconnect immediately stops click, clears device selection, and sets warning", async () => {
        bandState.update((s) => ({ ...s, cueDeviceId: "usb-iem", cueClickRunning: true, cueBeat: 2, cueError: "" }))
        await handleCueDeviceDisconnected("Second audio output was unplugged")
        const st = get(bandState)
        expect(st.cueClickRunning).toBe(false)
        expect(st.cueDeviceId).toBe("")
        expect(st.cueBeat).toBe(0)
        expect(st.cueError).toContain("unplugged")
    })

    it("110-H2: interleaves line.chords inline as [Chord] and extracts songKey for musician Nashville/transpose", () => {
        const slide = {
            items: [
                {
                    lines: [
                        {
                            text: [{ value: "Amazing grace how sweet" }],
                            chords: [
                                { pos: 0, key: "G" },
                                { pos: 8, key: "C" }
                            ]
                        }
                    ]
                }
            ]
        }
        expect(formatSlideWithChords(slide)).toBe("[G]Amazing [C]grace how sweet")
        expect(extractSongKey({ meta: { key: "G" } })).toBe("G")
        expect(extractSongKey({ quickAccess: { metadata: { key: "Bb" } } })).toBe("Bb")
    })
})
