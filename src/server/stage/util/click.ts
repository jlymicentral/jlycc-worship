// A musician's own metronome: beats are timed on the audio clock, so a busy screen cannot make them drift.

/** Average of the last taps; a pause of more than two seconds starts over. */
export function tapTempo(taps: number[], now: number) {
    const recent = taps.length && now - taps[taps.length - 1] < 2000 ? [...taps.slice(-4), now] : [now]
    const tempo = recent.length > 1 ? Math.round((60000 * (recent.length - 1)) / (now - recent[0])) : 0
    return { taps: recent, tempo: tempo ? Math.min(300, Math.max(30, tempo)) : 0 }
}

export const clampBeats = (value: unknown) => {
    const n = Math.trunc(Number(value))
    return Number.isFinite(n) ? Math.min(16, Math.max(1, n)) : 4
}

export const beatsOf = (time: string) => clampBeats(parseInt(time, 10) || 4)

export function createClick(context: () => AudioContext = () => new AudioContext()) {
    let audio: AudioContext | null = null
    let timer: ReturnType<typeof setInterval> | null = null
    let next = 0
    let beat = 0
    let tempo = 120
    let beats = 4
    let muted = false
    let queued: { at: number; beat: number }[] = []

    function schedule() {
        if (!audio) return
        // a phone that slept comes back on the next beat instead of playing all the missed ones
        if (next < audio.currentTime) next = audio.currentTime + 0.02
        while (next < audio.currentTime + 0.2) {
            if (!muted) {
                const tone = audio.createOscillator()
                const volume = audio.createGain()
                tone.frequency.value = beat ? 1000 : 1600
                volume.gain.setValueAtTime(beat ? 0.5 : 1, next)
                volume.gain.exponentialRampToValueAtTime(0.001, next + 0.05)
                tone.connect(volume).connect(audio.destination)
                tone.start(next)
                tone.stop(next + 0.06)
            }
            queued.push({ at: next, beat })
            next += 60 / tempo
            beat = (beat + 1) % beats
        }
    }

    return {
        set(values: { tempo?: number; beats?: number; muted?: boolean }) {
            if (values.tempo) tempo = Math.min(300, Math.max(30, values.tempo))
            if (values.beats !== undefined) beats = clampBeats(values.beats)
            if (values.muted !== undefined) muted = values.muted
        },
        start() {
            // made on the tap that starts it: phones only allow sound then
            audio ||= context()
            void audio.resume()
            beat = 0
            queued = []
            next = audio.currentTime + 0.05
            if (timer) clearInterval(timer)
            timer = setInterval(schedule, 40)
            schedule()
        },
        stop() {
            if (timer) clearInterval(timer)
            timer = null
            queued = []
        },
        /** The beat sounding now (0 is the accent), for the flash. -1 before the first. */
        now() {
            if (!audio || !timer) return -1
            while (queued.length > 1 && queued[1].at <= audio.currentTime) queued.shift()
            return queued.length && queued[0].at <= audio.currentTime ? queued[0].beat : -1
        }
    }
}
