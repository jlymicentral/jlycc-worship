<script lang="ts">
    import { checkSpeechModel, speechModel } from "./speechModel"
    import { ACTIONS } from "../../../utils/keymap"
    import { keyTip } from "../../../utils/keytips"
    import { onDestroy, onMount } from "svelte"
    import { fade } from "svelte/transition"
    import { Main } from "../../../../types/IPC/Main"
    import { audioClippedAt, audioLevelStore, inputMissing, SpeechToText, resolveSttEngine } from "../../../ai/stt/stt"
    import { requestMain } from "../../../IPC/main"
    import { activePopup, ai, loaded, mediaDownloads } from "../../../stores"
    import { acceptSuggestion, autopilotLog, autopilotMode, autopilotPanelOpen, autopilotPausedUntil, autopilotReplay, autopilotSuggestion, dismissSuggestion, heldVerseReturn, progressiveBibleHint, restoreAutopilotMode, returnToPreacherSlide, setAutopilotMode, undoLogEntry, watchManualInput } from "./autopilot"
    import { pendingLearnOffer } from "./listenStore"
    import LearnMishearingChip from "./LearnMishearingChip.svelte"
    import { AUTOPILOT_SAMPLE } from "./autopilotSample"

    let restored = false
    $: if ($loaded && !restored) {
        restored = true
        restoreAutopilotMode()
    }
    $: autoShow = $autopilotMode === "auto"

    let listening = false
    let message = ""
    let micId = ""
    let mics: { deviceId: string; label: string }[] = []
    $: modelReady = $speechModel.ready
    let downloading = false
    $: updateAvailable = $speechModel.update
    let now = Date.now()

    const engine = resolveSttEngine()
    $: micId = $ai?.stt?.micDeviceId || ""
    $: clipping = listening && now - $audioClippedAt < 3000
    let heardAt = Date.now()
    $: if ($audioLevelStore > 0 || !listening) heardAt = Date.now()
    $: silent = listening && now - heardAt > 8000
    $: pausedLeft = Math.max(0, Math.ceil(($autopilotPausedUntil - now) / 1000))
    $: download = $mediaDownloads.get("nemotron")
    $: percent = download?.total ? Math.min(100, Math.floor((download.progress / download.total) * 100)) : 0

    let stopWatching = () => {}
    let tick: ReturnType<typeof setInterval>
    onMount(() => {
        stopWatching = watchManualInput()
        tick = setInterval(() => (now = Date.now()), 1000)
    })
    onDestroy(() => {
        stopWatching()
        clearInterval(tick)
    })

    async function loadMics() {
        try {
            const devices = await navigator.mediaDevices.enumerateDevices()
            mics = devices.filter((d) => d.kind === "audioinput" && d.deviceId !== "default").map((d) => ({ deviceId: d.deviceId, label: d.label || "Microphone" }))
        } catch {
            mics = []
        }
    }

    $: if ($autopilotPanelOpen) {
        loadMics()
        checkSpeechModel()
    }

    async function downloadModel() {
        if (downloading) return
        downloading = true
        await requestMain(Main.AI_SETUP, { action: "download", engineId: engine }, undefined, 60 * 60 * 1000).catch(() => {})
        downloading = false
        checkSpeechModel()
    }

    function chooseMic(e: Event) {
        const id = (e.target as HTMLSelectElement).value
        ai.update((a: any) => ({ ...a, stt: { ...(a.stt || {}), micDeviceId: id } }))
        if (listening) startListening()
    }

    async function startListening() {
        message = ""
        if (modelReady === false) {
            message = "The speech model is not downloaded yet. Use the Download button."
            return
        }
        // the Bibles may not have been ready at startup: index them again
        if ($autopilotMode !== "off") setAutopilotMode($autopilotMode)
        const result: any = await SpeechToText.enable().catch((err) => ({ ok: false, error: err?.message }))
        listening = !!result?.ok
        if (!listening) message = result?.error || "Could not start the microphone."
    }

    function stopListening() {
        SpeechToText.disable()
        listening = false
    }

    function runSample() {
        const found = autopilotReplay(AUTOPILOT_SAMPLE, { start: true })
        message = found.length ? `Test finished: ${found.length} actions found, nothing was shown. See the list below.` : "Test finished: nothing found."
    }

    function keydown(e: KeyboardEvent) {
        if (e.key === "Escape" && $autopilotPanelOpen) autopilotPanelOpen.set(false)
    }
    const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })
</script>

<svelte:window on:keydown={keydown} />

{#if $autopilotSuggestion}
    <div class="chip" data-autopilot transition:fade={{ duration: 80 }}>
        <span><b>Autopilot:</b> {$autopilotSuggestion.label}</span>
        <button class="go" on:click={acceptSuggestion}>Show [F7]</button>
        <button on:click={dismissSuggestion}>Skip</button>
    </div>
{:else if $pendingLearnOffer}
    <LearnMishearingChip />
{:else if $progressiveBibleHint}
    <div class="chip" data-autopilot data-testid="progressive-bible-hint" transition:fade={{ duration: 80 }}>
        <span><b>Bible lookup:</b> {$progressiveBibleHint.label}…</span>
        <button on:click={() => progressiveBibleHint.set(null)}>Dismiss</button>
    </div>
{:else if $heldVerseReturn}
    <div class="chip" data-autopilot data-testid="held-verse-return" transition:fade={{ duration: 80 }}>
        <span><b>Holding verse</b></span>
        <button class="go" on:click={returnToPreacherSlide}>Back to {$heldVerseReturn.label} [Space]</button>
    </div>
{/if}

{#if $autopilotPanelOpen && !$activePopup}
    <div class="panel" data-autopilot transition:fade={{ duration: 80 }}>
        <div class="head">
            <b>Autopilot</b>
            <button class="x" data-title="Close [Esc]" on:click={() => autopilotPanelOpen.set(false)}>×</button>
        </div>

        <button class="toggle" class:autoOn={autoShow} role="switch" aria-checked={autoShow} on:click={() => setAutopilotMode(autoShow ? "suggest" : "auto")}>
            <span>Auto-show verse</span>
            <b>{autoShow ? "ON" : "OFF"}</b>
        </button>
        <p class="hint">
            {#if autoShow}Puts verses and song slides on the screen by itself.{:else if $autopilotMode === "suggest"}Only suggests. F7 shows it.{:else}Autopilot is off (F9). It does nothing.{/if}
            {#if $autopilotMode !== "off"}F9 turns it off. Any click or key pauses it for 30 seconds.{/if}
        </p>
        {#if $autopilotMode !== "off"}<button data-title={keyTip("Turn Autopilot off", ACTIONS.autopilotOff.def)} on:click={() => setAutopilotMode("off")}>Turn Autopilot off</button>{/if}
        {#if $autopilotMode !== "off" && pausedLeft > 0}<p class="warn">Paused for {pausedLeft} s (you used the app).</p>{/if}

        <div class="row">
            <label for="ap-mic">Audio input</label>
            <select id="ap-mic" value={micId} on:change={chooseMic}>
                <option value="">System default</option>
                {#each mics as m}<option value={m.deviceId}>{m.label}</option>{/each}
            </select>
        </div>
        <div class="meter" class:clipping title="Input level"><div style="width: {Math.min(100, Math.round($audioLevelStore * 100))}%"></div></div>
        {#if clipping}<p class="warn">Input is clipping. Turn down the mixer send or the PC line-in level.</p>{/if}
        {#if silent}<p class="warn">No sound on this input. Check the cable and the mixer send.</p>{/if}
        {#if listening && $inputMissing}<p class="warn">The saved audio input is not connected. Listening on another input.</p>{/if}

        {#if modelReady === false}
            <div class="row">
                <span>Speech model is missing.</span>
                <button on:click={downloadModel} disabled={downloading}>{downloading ? `Downloading ${percent}%` : "Download (offline use)"}</button>
            </div>
        {/if}

        {#if updateAvailable}
            <div class="row">
                <span>A faster speech model is available. The old one works until it is downloaded.</span>
                <button on:click={downloadModel} disabled={downloading}>{downloading ? `Downloading ${percent}%` : "Download"}</button>
            </div>
        {/if}

        <div class="row">
            {#if listening}<button on:click={stopListening}>Stop listening</button>{:else}<button class="go" on:click={startListening}>Start listening</button>{/if}
            <button on:click={runSample}>Test with sample (no audio)</button>
        </div>
        {#if message}<p class="hint">{message}</p>{/if}

        <div class="log">
            {#each $autopilotLog.slice(0, 8) as e (e.id)}
                <div class="entry">
                    <span class="t">{time(e.at)}</span>
                    <span class="l">{e.label}</span>
                    <span class="s {e.status}">{e.status}{e.reason ? `: ${e.reason}` : ""}</span>
                    {#if e.status === "done" && e.undo}<button on:click={() => undoLogEntry(e.id)}>Undo</button>{/if}
                </div>
            {:else}
                <p class="hint">Nothing yet.</p>
            {/each}
        </div>
    </div>
{/if}

<style>
    .panel,
    .chip {
        position: fixed;
        z-index: 5003;
        background-color: var(--primary);
        border: 1px solid var(--primary-lighter);
        border-radius: 10px;
        box-shadow: 0 8px 28px rgb(0 0 0 / 0.5);
        color: var(--text);
    }
    .panel {
        right: 16px;
        top: 70px;
        width: 380px;
        max-width: 92vw;
        max-height: 80vh;
        overflow: auto;
        padding: 12px;
        display: flex;
        flex-direction: column;
        gap: 8px;
    }
    .chip {
        left: 50%;
        bottom: 56px;
        transform: translateX(-50%);
        display: flex;
        gap: 10px;
        align-items: center;
        padding: 10px 14px;
        border-color: #f5a623;
    }
    .head {
        display: flex;
        justify-content: space-between;
    }
    .toggle {
        display: flex;
        justify-content: space-between;
        font-size: 1.05em;
        padding: 10px 12px;
    }
    button {
        padding: 6px 10px;
        border-radius: 6px;
        border: 1px solid var(--primary-lighter);
        background: var(--primary-darker);
        color: var(--text);
        cursor: pointer;
    }
    button.autoOn {
        background: #1e8e3e;
    }
    button.go {
        background: #1e8e3e;
        color: #fff;
    }
    .row {
        display: flex;
        gap: 8px;
        align-items: center;
        justify-content: space-between;
    }
    select {
        flex: 1;
        min-width: 0;
        background: var(--primary-darker);
        color: var(--text);
        border: 1px solid var(--primary-lighter);
        border-radius: 6px;
        padding: 5px;
    }
    .meter {
        height: 8px;
        background: var(--primary-darker);
        border: 1px solid var(--primary-lighter);
        border-radius: 4px;
        overflow: hidden;
    }
    .meter div {
        height: 100%;
        background: #1e8e3e;
        transition: width 0.1s linear;
    }
    .meter.clipping div {
        background: #d93025;
    }
    .hint {
        white-space: normal;
        font-size: 0.8em;
        opacity: 0.7;
        margin: 0;
    }
    .warn {
        color: #f5a623;
        margin: 0;
        font-size: 0.85em;
    }
    .log {
        display: flex;
        flex-direction: column;
        gap: 4px;
    }
    .entry {
        display: flex;
        gap: 6px;
        align-items: center;
        font-size: 0.85em;
    }
    .entry .l {
        flex: 1;
    }
    .t {
        opacity: 0.6;
    }
    .s.skipped {
        color: #f5a623;
    }
    .s.done {
        color: #6fd283;
    }
    .x {
        padding: 0 8px;
    }
</style>
