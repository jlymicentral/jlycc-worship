// Band Mode audio engine:
// 1. Click + section voice cues ("Intro", "Verse", "Chorus", "Bridge", "Tag", "Outro") routed ONLY to an explicitly chosen
//    second audio output (never default/program/stream). Strictly OFF if no second output is selected or setSinkId fails.
// 2. Synthesized ambient worship pad by key (zero licensed audio files) with smooth crossfade on key change.

import { writable, get } from "svelte/store"

export const PAD_KEYS = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"] as const
export type PadKey = (typeof PAD_KEYS)[number]

// Fundamental Hz for C3..B3 (warm ambient drone register)
const KEY_BASE_HZ: Record<PadKey, number> = {
    C: 130.81,
    "C#": 138.59,
    D: 146.83,
    Eb: 155.56,
    E: 164.81,
    F: 174.61,
    "F#": 185.0,
    G: 196.0,
    Ab: 207.65,
    A: 220.0,
    Bb: 233.08,
    B: 246.94
}

export function keyFrequency(key: string): number {
    const normalized = (key || "").trim().replace(/♭/g, "b").replace(/♯/g, "#")
    const map: Record<string, PadKey> = {
        C: "C", "C#": "C#", Db: "C#", D: "D", "D#": "Eb", Eb: "Eb", E: "E",
        F: "F", "F#": "F#", Gb: "F#", G: "G", "G#": "Ab", Ab: "Ab", A: "A",
        "A#": "Bb", Bb: "Bb", B: "B"
    }
    const k = map[normalized] || "C"
    return KEY_BASE_HZ[k]
}

// Guard: click & cues are ONLY allowed on an explicit non-default second output device
export function isValidSecondCueOutput(deviceId: string | null | undefined, programDeviceId = "default"): boolean {
    const id = String(deviceId || "").trim()
    if (!id || id === "none" || id === "default" || id === "communications") return false
    if (programDeviceId && id === programDeviceId) return false
    return true
}

export interface BandState {
    cueDeviceId: string
    cueClickRunning: boolean
    cueBpm: number
    cueBeats: number
    cueBeat: number
    lastCue: string
    padKey: PadKey
    padPlaying: boolean
    padVolume: number
    padCrossfadeSec: number
    cueError: string
}

export const bandState = writable<BandState>({
    cueDeviceId: "",
    cueClickRunning: false,
    cueBpm: 120,
    cueBeats: 4,
    cueBeat: 0,
    lastCue: "",
    padKey: "G",
    padPlaying: false,
    padVolume: 0.35,
    padCrossfadeSec: 2.0,
    cueError: ""
})

// ---- Isolated Second-Output Cue Engine (NEVER connected to program/stream AudioRoutingManager) ----
let cueCtx: AudioContext | null = null
let cueAudioEl: HTMLAudioElement | null = null
let cueDestNode: AudioNode | null = null
let cueRoutedDevice = ""
let cueTimer: ReturnType<typeof setInterval> | null = null
let cueNextTime = 0
let cueBeatIdx = 1

async function ensureIsolatedCueSink(deviceId: string): Promise<AudioContext | null> {
    if (!isValidSecondCueOutput(deviceId)) return null
    if (cueCtx && cueRoutedDevice === deviceId && cueDestNode) {
        if (cueCtx.state === "suspended") await cueCtx.resume().catch(() => {})
        return cueCtx
    }

    await teardownCueSink()
    const AudioCtx = (window as any).AudioContext || (window as any).webkitAudioContext
    if (!AudioCtx) return null
    const ctx: AudioContext = new AudioCtx()

    // Prefer AudioContext.setSinkId (Chromium/Electron); fall back to hidden <audio> with MediaStreamDestination + setSinkId
    if (typeof (ctx as any).setSinkId === "function") {
        try {
            await (ctx as any).setSinkId(deviceId)
            cueCtx = ctx
            cueDestNode = ctx.destination
            cueRoutedDevice = deviceId
            return ctx
        } catch {
            // fall through to <audio> sink
        }
    }

    const streamDest = ctx.createMediaStreamDestination()
    const el = document.createElement("audio")
    el.srcObject = streamDest.stream
    if (typeof (el as any).setSinkId !== "function") {
        await ctx.close().catch(() => {})
        return null
    }
    try {
        await (el as any).setSinkId(deviceId)
        await el.play()
        cueCtx = ctx
        cueAudioEl = el
        cueDestNode = streamDest
        cueRoutedDevice = deviceId
        return ctx
    } catch {
        await ctx.close().catch(() => {})
        return null
    }
}

async function teardownCueSink() {
    if (cueAudioEl) {
        try {
            cueAudioEl.pause()
            cueAudioEl.srcObject = null
        } catch {}
        cueAudioEl = null
    }
    if (cueCtx) {
        try {
            await cueCtx.close()
        } catch {}
        cueCtx = null
    }
    cueDestNode = null
    cueRoutedDevice = ""
}

export async function setCueOutputDevice(deviceId: string) {
    stopCueClick()
    if (!isValidSecondCueOutput(deviceId)) {
        await teardownCueSink()
        bandState.update((s) => ({ ...s, cueDeviceId: "", cueError: "" }))
        return
    }
    bandState.update((s) => ({ ...s, cueDeviceId: deviceId, cueError: "" }))
}

function scheduleCueTick(ctx: AudioContext, dest: AudioNode, time: number, accent: boolean) {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = "triangle"
    osc.frequency.setValueAtTime(accent ? 1480 : 980, time)
    gain.gain.setValueAtTime(0.0001, time)
    gain.gain.exponentialRampToValueAtTime(accent ? 0.5 : 0.3, time + 0.004)
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.045)
    osc.connect(gain)
    gain.connect(dest)
    osc.start(time)
    osc.stop(time + 0.05)
}

export async function startCueClick(bpm?: number, beats?: number): Promise<boolean> {
    const st = get(bandState)
    const nextBpm = Math.max(40, Math.min(240, Number(bpm ?? st.cueBpm) || 120))
    const nextBeats = Math.max(1, Math.min(12, Number(beats ?? st.cueBeats) || 4))
    if (!isValidSecondCueOutput(st.cueDeviceId)) {
        bandState.update((s) => ({ ...s, cueClickRunning: false, cueBpm: nextBpm, cueBeats: nextBeats, cueError: "Select a second audio output for Click & Cues." }))
        return false
    }
    const ctx = await ensureIsolatedCueSink(st.cueDeviceId)
    if (!ctx || !cueDestNode) {
        bandState.update((s) => ({ ...s, cueClickRunning: false, cueError: "Could not route to the selected second audio output." }))
        return false
    }

    stopCueClick()
    cueBeatIdx = 1
    cueNextTime = ctx.currentTime + 0.03
    bandState.update((s) => ({ ...s, cueClickRunning: true, cueBpm: nextBpm, cueBeats: nextBeats, cueBeat: 1, cueError: "" }))

    const tick = () => {
        const cur = get(bandState)
        if (!cur.cueClickRunning || !cueCtx || !cueDestNode) return
        const spb = 60 / cur.cueBpm
        while (cueNextTime < cueCtx.currentTime + 0.2) {
            const beatNum = cueBeatIdx
            scheduleCueTick(cueCtx, cueDestNode, cueNextTime, beatNum === 1)
            const delayMs = Math.max(0, (cueNextTime - cueCtx.currentTime) * 1000)
            setTimeout(() => {
                if (get(bandState).cueClickRunning) bandState.update((s) => ({ ...s, cueBeat: beatNum }))
            }, delayMs)
            cueNextTime += spb
            cueBeatIdx = (cueBeatIdx % cur.cueBeats) + 1
        }
    }
    cueTimer = setInterval(tick, 30)
    tick()
    return true
}

export function stopCueClick() {
    if (cueTimer) {
        clearInterval(cueTimer)
        cueTimer = null
    }
    bandState.update((s) => ({ ...s, cueClickRunning: false, cueBeat: 0 }))
}

// Distinct vowel-formant synthesized voice cues routed strictly to the isolated second output
const CUE_PROFILES: Record<string, Array<{ f1: number; f2: number; pitch: number; dur: number }>> = {
    intro: [{ f1: 300, f2: 2200, pitch: 220, dur: 0.14 }, { f1: 500, f2: 900, pitch: 196, dur: 0.18 }],
    verse: [{ f1: 520, f2: 1450, pitch: 210, dur: 0.24 }],
    chorus: [{ f1: 600, f2: 950, pitch: 262, dur: 0.16 }, { f1: 500, f2: 1400, pitch: 294, dur: 0.2 }],
    bridge: [{ f1: 360, f2: 2050, pitch: 247, dur: 0.22 }],
    tag: [{ f1: 720, f2: 1650, pitch: 277, dur: 0.18 }],
    outro: [{ f1: 700, f2: 1100, pitch: 196, dur: 0.16 }, { f1: 450, f2: 850, pitch: 165, dur: 0.22 }]
}

export async function playSectionCue(label: string): Promise<boolean> {
    const clean = String(label || "").trim()
    if (!clean) return false
    const st = get(bandState)
    if (!isValidSecondCueOutput(st.cueDeviceId)) return false
    const ctx = await ensureIsolatedCueSink(st.cueDeviceId)
    if (!ctx || !cueDestNode) return false

    const key = Object.keys(CUE_PROFILES).find((k) => clean.toLowerCase().includes(k)) || "verse"
    const syllables = CUE_PROFILES[key]
    let t = ctx.currentTime + 0.01

    for (const syl of syllables) {
        const osc = ctx.createOscillator()
        const f1 = ctx.createBiquadFilter()
        const f2 = ctx.createBiquadFilter()
        const gain = ctx.createGain()

        osc.type = "sawtooth"
        osc.frequency.setValueAtTime(syl.pitch, t)

        f1.type = "bandpass"
        f1.frequency.setValueAtTime(syl.f1, t)
        f1.Q.setValueAtTime(4, t)

        f2.type = "bandpass"
        f2.frequency.setValueAtTime(syl.f2, t)
        f2.Q.setValueAtTime(5, t)

        gain.gain.setValueAtTime(0.0001, t)
        gain.gain.linearRampToValueAtTime(0.32, t + 0.025)
        gain.gain.exponentialRampToValueAtTime(0.0001, t + syl.dur)

        osc.connect(f1)
        osc.connect(f2)
        f1.connect(gain)
        f2.connect(gain)
        gain.connect(cueDestNode)

        osc.start(t)
        osc.stop(t + syl.dur + 0.02)
        t += syl.dur + 0.04
    }

    bandState.update((s) => ({ ...s, lastCue: clean }))
    return true
}

// ---- Synthesized Worship Pad Player (100% Web Audio drone, zero licensed samples, smooth crossfade) ----
interface ActivePadVoice {
    oscs: OscillatorNode[]
    gain: GainNode
    filter: BiquadFilterNode
}

let padCtx: AudioContext | null = null
let activePad: ActivePadVoice | null = null

function ensurePadCtx(): AudioContext | null {
    if (padCtx) {
        if (padCtx.state === "suspended") void padCtx.resume().catch(() => {})
        return padCtx
    }
    const AudioCtx = (window as any).AudioContext || (window as any).webkitAudioContext
    if (!AudioCtx) return null
    padCtx = new AudioCtx()
    return padCtx
}

function buildPadVoice(ctx: AudioContext, key: PadKey, targetVol: number, fadeSec: number): ActivePadVoice {
    const base = keyFrequency(key)
    const now = ctx.currentTime
    const filter = ctx.createBiquadFilter()
    filter.type = "lowpass"
    filter.frequency.setValueAtTime(620, now)
    filter.Q.setValueAtTime(0.8, now)

    const gain = ctx.createGain()
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.linearRampToValueAtTime(Math.max(0.001, targetVol), now + Math.max(0.1, fadeSec))

    // Warm ambient drone: sub octave + root + detuned root + fifth + upper octave
    const ratios: Array<{ mult: number; detune: number; type: OscillatorType; level: number }> = [
        { mult: 0.5, detune: 0, type: "sine", level: 0.35 },
        { mult: 1.0, detune: -5, type: "triangle", level: 0.25 },
        { mult: 1.0, detune: 5, type: "triangle", level: 0.25 },
        { mult: 1.498, detune: 3, type: "sine", level: 0.2 },
        { mult: 2.0, detune: -3, type: "sine", level: 0.14 }
    ]

    const oscs: OscillatorNode[] = []
    for (const r of ratios) {
        const osc = ctx.createOscillator()
        const subGain = ctx.createGain()
        osc.type = r.type
        osc.frequency.setValueAtTime(base * r.mult, now)
        osc.detune.setValueAtTime(r.detune, now)
        subGain.gain.setValueAtTime(r.level, now)
        osc.connect(subGain)
        subGain.connect(filter)
        osc.start(now)
        oscs.push(osc)
    }

    filter.connect(gain)
    gain.connect(ctx.destination)
    return { oscs, gain, filter }
}

function fadeOutPadVoice(ctx: AudioContext, voice: ActivePadVoice | null, fadeSec: number) {
    if (!voice) return
    const now = ctx.currentTime
    const dur = Math.max(0.1, fadeSec)
    try {
        voice.gain.gain.cancelScheduledValues(now)
        voice.gain.gain.setValueAtTime(Math.max(0.0001, voice.gain.gain.value), now)
        voice.gain.gain.linearRampToValueAtTime(0.0001, now + dur)
        for (const osc of voice.oscs) osc.stop(now + dur + 0.05)
    } catch {}
}

export function startOrCrossfadePad(key?: PadKey) {
    const st = get(bandState)
    const nextKey = key || st.padKey
    const ctx = ensurePadCtx()
    if (!ctx) return false
    const fadeSec = st.padCrossfadeSec || 2.0
    const prev = activePad
    activePad = buildPadVoice(ctx, nextKey, st.padVolume, fadeSec)
    fadeOutPadVoice(ctx, prev, fadeSec)
    bandState.update((s) => ({ ...s, padKey: nextKey, padPlaying: true }))
    return true
}

export function stopPad() {
    if (padCtx && activePad) {
        const st = get(bandState)
        fadeOutPadVoice(padCtx, activePad, Math.min(1.5, st.padCrossfadeSec || 1.2))
        activePad = null
    }
    bandState.update((s) => ({ ...s, padPlaying: false }))
}

export function setPadVolume(vol: number) {
    const clamped = Math.max(0, Math.min(1, Number(vol) || 0))
    bandState.update((s) => ({ ...s, padVolume: clamped }))
    if (padCtx && activePad) {
        activePad.gain.gain.setTargetAtTime(Math.max(0.0001, clamped), padCtx.currentTime, 0.05)
    }
}
