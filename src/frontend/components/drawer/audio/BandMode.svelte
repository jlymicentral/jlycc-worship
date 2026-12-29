<script lang="ts">
    import { onMount } from "svelte"
    import { activeShow, metronome, outLocked, outputs, showsCache, special } from "../../../stores"
    import { selectSlideByIndex } from "../../actions/apiHelper"
    import { _show } from "../../helpers/shows"
    import { bandState, confirmCueOutput, extractSongBpm, filterSecondCueOutputs, PAD_KEYS, playCueTestTone, playSectionCue, setBlockedProgramOutputs, setCueOutputDevice, setPadVolume, startCueClick, startOrCrossfadePad, stopCueClick, stopPad, type PadKey } from "./bandEngine"

    interface ShowSection {
        label: string
        slideIndex: number
    }

    let audioOutputs: { deviceId: string; label: string }[] = []
    let currentSectionIdx = -1

    $: routedProgram = [$special?.audioOutput].filter(Boolean) as string[]
    $: setBlockedProgramOutputs(routedProgram)

    async function loadAudioOutputs() {
        try {
            const list = await navigator.mediaDevices?.enumerateDevices?.()
            audioOutputs = filterSecondCueOutputs(list || [], routedProgram)
        } catch {
            audioOutputs = []
        }
    }

    onMount(() => {
        loadAudioOutputs()
    })

    $: showId = $activeShow?.type === "show" ? $activeShow.id : ""
    $: sections = buildSections(showId, $showsCache)

    // Auto-load song BPM metadata into Band Mode metronome when switching songs
    let lastAutoBpmKey = ""
    $: if (showId && $showsCache?.[showId]) {
        const songBpm = extractSongBpm($showsCache[showId])
        const key = `${showId}:${songBpm ?? ""}`
        if (songBpm && key !== lastAutoBpmKey) {
            lastAutoBpmKey = key
            if ($metronome?.tempo !== songBpm) {
                metronome.update((m) => ({ ...m, tempo: songBpm }))
                if ($bandState.cueClickRunning) void startCueClick(songBpm, $metronome?.beats || 4)
            }
        }
    }

    function buildSections(id: string, cache: Record<string, any>): ShowSection[] {
        if (!id || !cache?.[id]) return []
        const show = cache[id]
        const refs: any[] = _show(id).layouts("active").ref()?.[0] || []
        const out: ShowSection[] = []
        let lastGroup = ""
        refs.forEach((ref, idx) => {
            const slide = show.slides?.[ref.id]
            const label = String(slide?.group || "").trim()
            if (label && label !== lastGroup) {
                out.push({ label, slideIndex: idx })
                lastGroup = label
            } else if (!label && idx === 0) {
                out.push({ label: "Slide 1", slideIndex: 0 })
                lastGroup = "Slide 1"
            }
        })
        return out
    }

    // Track which section is currently live so Repeat jumps back to its first slide
    $: {
        const firstOut: any = Object.values($outputs).find((o: any) => o?.enabled && !o?.stageOutput)
        const liveIdx = firstOut?.out?.slide?.id === showId ? Number(firstOut?.out?.slide?.index) : -1
        if (liveIdx >= 0 && sections.length) {
            let found = 0
            for (let i = 0; i < sections.length; i++) {
                if (sections[i].slideIndex <= liveIdx) found = i
            }
            currentSectionIdx = found
        } else {
            currentSectionIdx = -1
        }
    }

    async function jumpToSection(sec: ShowSection) {
        if (!showId || $outLocked) return
        // 1. Move lyrics (+ musician phones follow live slide)
        await selectSlideByIndex({ showId, index: sec.slideIndex })
        // 2. Fire section cue strictly to chosen second audio output (no-op if none selected)
        void playSectionCue(sec.label)
    }

    async function repeatCurrentSection() {
        const sec = sections[currentSectionIdx] || sections[0]
        if (sec) await jumpToSection(sec)
    }

    async function toggleCueClick() {
        if ($bandState.cueClickRunning) {
            stopCueClick()
        } else {
            await startCueClick($metronome?.tempo || 120, $metronome?.beats || 4)
        }
    }

    function selectPadKey(key: PadKey) {
        startOrCrossfadePad(key)
    }

    const QUICK_CUES = ["Intro", "Verse", "Chorus", "Bridge", "Tag", "Outro"]
</script>

<section class="band-mode" data-testid="band-mode-panel" aria-label="Band Mode">
    <div class="band-head">
        <strong>Band Mode</strong>
        <span class="band-sub">Free · Offline · Click/Cues isolated to 2nd output</span>
    </div>

    <div class="band-grid">
        <!-- 1. Second-Output Click & Voice Cues -->
        <div class="band-card">
            <div class="card-title">Click &amp; Voice Cues (2nd Output Only)</div>
            <div class="row">
                <select
                    aria-label="Second audio output for click and cues"
                    value={$bandState.cueDeviceId}
                    on:change={(e) => setCueOutputDevice(e.currentTarget.value)}
                >
                    <option value="">None (Click &amp; Cues OFF)</option>
                    {#each audioOutputs as dev}
                        <option value={dev.deviceId}>{dev.label}</option>
                    {/each}
                </select>
                <button type="button" class="btn" on:click={loadAudioOutputs} title="Refresh audio devices">↻</button>
                <button
                    type="button"
                    class="btn primary"
                    disabled={!$bandState.cueDeviceId || !$bandState.cueDeviceConfirmed}
                    on:click={toggleCueClick}
                >
                    {$bandState.cueClickRunning ? `Stop Click (${$bandState.cueBeat || 1}/${$bandState.cueBeats})` : `Start Click (${$metronome?.tempo || 120} BPM)`}
                </button>
            </div>
            {#if $bandState.cueDeviceId && !$bandState.cueDeviceConfirmed}
                <div class="row" data-testid="cue-test-tone-bar">
                    <button type="button" class="btn" on:click={playCueTestTone}>Play Test Tone</button>
                    {#if $bandState.cueTestTonePlayed}
                        <span class="note">Heard ONLY in headphones/IEM (not PA)?</span>
                        <button type="button" class="btn primary small" on:click={() => confirmCueOutput(true)}>Yes, Confirm</button>
                        <button type="button" class="btn small" on:click={() => confirmCueOutput(false)}>No</button>
                    {/if}
                </div>
            {/if}
            <div class="row cue-row">
                {#each QUICK_CUES as cue}
                    <button type="button" class="btn small" disabled={!$bandState.cueDeviceId || !$bandState.cueDeviceConfirmed} on:click={() => playSectionCue(cue)}>{cue}</button>
                {/each}
            </div>
            {#if $bandState.cueError}
                <div class="note warn">{$bandState.cueError}</div>
            {:else if !$bandState.cueDeviceId}
                <div class="note">Click &amp; cues stay OFF until you pick a second audio output (headphones/IEM). Never sent to program/stream.</div>
            {:else if $bandState.lastCue}
                <div class="note">Last cue sent to 2nd output: <strong>{$bandState.lastCue}</strong></div>
            {/if}
        </div>

        <!-- 2. Synthesized Ambient Key Pad -->
        <div class="band-card">
            <div class="card-title">
                <span>Ambient Pad (Synthesized · Crossfade)</span>
                {#if $bandState.padPlaying}
                    <button type="button" class="btn small danger" on:click={stopPad}>Stop Pad ({$bandState.padKey})</button>
                {/if}
            </div>
            <div class="keys-grid" role="group" aria-label="Pad key selector">
                {#each PAD_KEYS as k}
                    <button
                        type="button"
                        class="key-btn"
                        class:active={$bandState.padPlaying && $bandState.padKey === k}
                        on:click={() => selectPadKey(k)}
                    >
                        {k}
                    </button>
                {/each}
            </div>
            <div class="row">
                <span class="vol-label">Pad Vol</span>
                <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.02"
                    value={$bandState.padVolume}
                    aria-label="Pad volume"
                    on:input={(e) => setPadVolume(Number(e.currentTarget.value))}
                />
                <span class="vol-pct">{Math.round($bandState.padVolume * 100)}%</span>
            </div>
        </div>
    </div>

    <!-- 3. Section Jump / Repeat -->
    <div class="band-card">
        <div class="card-title">
            <span>Section Jump / Repeat (Lyrics + Phones + Cue)</span>
            <button type="button" class="btn small primary" disabled={!sections.length || $outLocked} on:click={repeatCurrentSection}>
                ↺ Repeat Section
            </button>
        </div>
        {#if sections.length}
            <div class="row section-row">
                {#each sections as sec, idx}
                    <button
                        type="button"
                        class="btn section-btn"
                        class:active={idx === currentSectionIdx}
                        disabled={$outLocked}
                        on:click={() => jumpToSection(sec)}
                    >
                        {sec.label}
                    </button>
                {/each}
            </div>
        {:else}
            <div class="note">Select a song in Show to enable one-tap section jumps.</div>
        {/if}
    </div>
</section>

<style>
    .band-mode {
        margin: 0 15px 15px;
        display: flex;
        flex-direction: column;
        gap: 10px;
        font-size: 12.5px;
    }
    .band-head {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
    }
    .band-sub {
        font-size: 11px;
        opacity: 0.7;
    }
    .band-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(290px, 1fr));
        gap: 10px;
    }
    .band-card {
        border: 1px solid var(--primary-lighter);
        border-radius: 8px;
        padding: 10px;
        background: var(--primary-darker);
        display: flex;
        flex-direction: column;
        gap: 8px;
    }
    .card-title {
        font-size: 11.5px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.03em;
        opacity: 0.85;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
    }
    .row {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
    }
    select {
        flex: 1;
        min-width: 150px;
        height: 28px;
        padding: 0 8px;
        border-radius: 5px;
        border: 1px solid var(--primary-lighter);
        background: var(--primary-darkest);
        color: var(--text);
        font-size: 12px;
    }
    .btn {
        height: 28px;
        padding: 0 10px;
        border-radius: 5px;
        border: 1px solid var(--primary-lighter);
        background: var(--primary-lighter);
        color: var(--text);
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
    }
    .btn.small {
        height: 24px;
        padding: 0 8px;
        font-size: 11px;
    }
    .btn.primary {
        background: var(--secondary);
        border-color: var(--secondary);
        color: #fff;
    }
    .btn.danger {
        background: #991b1b;
        border-color: #dc2626;
        color: #fff;
    }
    .btn.section-btn.active {
        background: #1d7a43;
        border-color: #22c55e;
        color: #fff;
    }
    .btn:disabled {
        opacity: 0.45;
        cursor: default;
    }
    .keys-grid {
        display: grid;
        grid-template-columns: repeat(6, 1fr);
        gap: 4px;
    }
    .key-btn {
        height: 28px;
        border-radius: 5px;
        border: 1px solid var(--primary-lighter);
        background: var(--primary);
        color: var(--text);
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
    }
    .key-btn.active {
        background: var(--secondary);
        border-color: var(--secondary);
        color: #fff;
    }
    .vol-label, .vol-pct {
        font-size: 11px;
        opacity: 0.78;
    }
    input[type="range"] {
        flex: 1;
    }
    .note {
        font-size: 11px;
        opacity: 0.72;
        line-height: 1.35;
    }
    .note.warn {
        color: #fca5a5;
        opacity: 1;
    }
</style>
