import { afterEach, describe, expect, it, vi } from "vitest"
import { get } from "svelte/store"
import { chordToNashville, extractSongKey, formatMusicianText, formatSlideWithChords, transposeKeyName } from "../../../utils/bandNashville"
import { bandState, confirmCueOutput, filterSecondCueOutputs, getBlockedProgramDeviceIds, handleCueDeviceDisconnected, isValidSecondCueOutput, keyFrequency, PAD_KEYS, playCueTestTone, playSectionCue, setCueOutputDevice, startCueClick, stopCueClick, stopPad } from "./bandEngine"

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

    it("0911-H5: blocks default speaker by label match even when Linux groupId differs from default entry", () => {
        const linuxDevices = [
            { kind: "audiooutput", deviceId: "default", groupId: "grp-default-alias", label: "Default - Built-in Audio Analog Stereo" },
            { kind: "audiooutput", deviceId: "alsa-builtin-real", groupId: "grp-different-on-pipewire", label: "Built-in Audio Analog Stereo" },
            { kind: "audiooutput", deviceId: "usb-iem", groupId: "grp-iem", label: "USB Audio IEM" }
        ]
        const blocked = getBlockedProgramDeviceIds(linuxDevices)
        expect(isValidSecondCueOutput("alsa-builtin-real", blocked)).toBe(false)
        expect(isValidSecondCueOutput("usb-iem", blocked)).toBe(true)
        expect(filterSecondCueOutputs(linuxDevices)).toEqual([{ deviceId: "usb-iem", label: "USB Audio IEM" }])
    })

    it("0911-C2/H3/H4: requires test-tone confirmation, recreates AudioContext on every start after stop (replug attack), and polling stops click when device vanishes without devicechange", async () => {
        let pluggedIn = true
        let ctxCreated = 0
        const closedSpies: Array<ReturnType<typeof vi.fn>> = []
        const setSinkIdSpies: Array<ReturnType<typeof vi.fn>> = []

        class FakeAudioContext {
            state = "running"
            currentTime = 0
            sinkId = "usb-iem"
            destination = {}
            setSinkId: any
            close: any
            resume = vi.fn(async () => {})
            addEventListener = vi.fn()
            constructor() {
                ctxCreated++
                this.setSinkId = vi.fn(async (id: string) => {
                    this.sinkId = id
                })
                this.close = vi.fn(async () => {
                    this.state = "closed"
                })
                setSinkIdSpies.push(this.setSinkId)
                closedSpies.push(this.close)
            }
            createOscillator() {
                return { type: "triangle", frequency: { setValueAtTime: vi.fn() }, connect: vi.fn(), start: vi.fn(), stop: vi.fn() }
            }
            createGain() {
                return { gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() }, connect: vi.fn() }
            }
        }

        const fakeDevices = () =>
            pluggedIn
                ? [
                      { kind: "audiooutput", deviceId: "default", groupId: "grp-pa", label: "Default" },
                      { kind: "audiooutput", deviceId: "usb-iem", groupId: "grp-iem", label: "USB IEM" }
                  ]
                : [{ kind: "audiooutput", deviceId: "default", groupId: "grp-pa", label: "Default" }]

        vi.stubGlobal("window", { AudioContext: FakeAudioContext })
        vi.stubGlobal("navigator", {
            mediaDevices: {
                enumerateDevices: vi.fn(async () => fakeDevices()),
                addEventListener: vi.fn() // intentionally never fires devicechange
            }
        })

        try {
            // H3: Before test-tone confirmation, startCueClick is refused even if device is selected
            await setCueOutputDevice("usb-iem")
            expect(get(bandState).cueDeviceConfirmed).toBe(false)
            expect(await startCueClick(120, 4)).toBe(false)

            // Play test tone and confirm -> now allowed
            expect(await playCueTestTone()).toBe(true)
            confirmCueOutput(true)
            expect(get(bandState).cueDeviceConfirmed).toBe(true)

            // H4: Start -> Stop -> Start must close old AudioContext and build a brand-new one with setSinkId("usb-iem")
            expect(await startCueClick(120, 4)).toBe(true)
            const firstRunCtxCount = ctxCreated
            stopCueClick()
            await new Promise((r) => setTimeout(r, 15))
            expect(closedSpies[closedSpies.length - 1]).toHaveBeenCalled()

            expect(await startCueClick(120, 4)).toBe(true)
            expect(ctxCreated).toBeGreaterThan(firstRunCtxCount)
            expect(setSinkIdSpies[setSinkIdSpies.length - 1]).toHaveBeenCalledWith("usb-iem")

            // C2: Remove device WITHOUT firing devicechange — 300 ms poll stops click & closes context
            pluggedIn = false
            await new Promise((r) => setTimeout(r, 420))

            const after = get(bandState)
            expect(after.cueClickRunning).toBe(false)
            expect(after.cueDeviceId).toBe("")
            expect(after.cueDeviceConfirmed).toBe(false)
            expect(after.cueError).toContain("unplugged")
            expect(closedSpies[closedSpies.length - 1]).toHaveBeenCalled()

            // Re-plugging usb-iem must NEVER auto-resume click
            pluggedIn = true
            await new Promise((r) => setTimeout(r, 350))
            expect(get(bandState).cueClickRunning).toBe(false)
            expect(get(bandState).cueDeviceId).toBe("")
        } finally {
            vi.unstubAllGlobals()
        }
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

    it("0911-LOW5: panic stop (stopCueClick + stopPad wired into clearAll/clearAudio) silences both click and pad", () => {
        bandState.update((s) => ({ ...s, cueClickRunning: true, cueBeat: 3, padPlaying: true }))
        stopCueClick()
        stopPad()
        const st = get(bandState)
        expect(st.cueClickRunning).toBe(false)
        expect(st.cueBeat).toBe(0)
        expect(st.padPlaying).toBe(false)
    })
})
