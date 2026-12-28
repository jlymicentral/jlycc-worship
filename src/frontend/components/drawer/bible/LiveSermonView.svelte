<script lang="ts">
    import { onDestroy, onMount } from "svelte"
    import { audioClippedAt, audioLevelStore, inputMissing, SpeechToText } from "../../../ai/stt/stt"
    import { ai } from "../../../stores"
    import { newToast } from "../../../utils/common"
    import { autopilotMode, autopilotPausedUntil, heldVerseReturn, progressiveBibleHint, returnToPreacherSlide, setAutopilotMode } from "./autopilot"
    import { bibleFastStep } from "./bibleFast"
    import {
        clearDetectionHistory,
        clearOutputKeepHistory,
        clearQueue,
        detectionIndexForKey,
        filterQueueItems,
        highlightTranscript,
        liveDetections,
        liveInterimText,
        liveSermonQueue,
        liveTranscriptLines,
        presentDetection,
        queueDetection,
        removeQueued,
        selectedDetectionId,
        type LiveDetection,
        type QueueFilter
    } from "./liveSermon"
    import { checkSpeechModel, speechModel } from "./speechModel"
    import { deleteSermonSession, endCurrentSermonSession, exportSessionFile, sermonSessions } from "./sermonSession"

    let listening = false
    let statusMsg = ""
    let now = Date.now()
    let heardAt = Date.now()
    let rightTab: "preview" | "queue" | "history" = "preview"
    let queueFilter: QueueFilter = "all"
    let transcriptBox: HTMLDivElement | null = null
    $: visibleQueue = filterQueueItems($liveSermonQueue, queueFilter)

    $: onlineEngine = Boolean($ai?.stt?.geminiLiveEnabled)
    $: engineLabel = onlineEngine ? "Online · Gemini Live (+ Offline backup)" : "Offline · Unlimited (0 tokens)"
    $: autoShow = $autopilotMode === "auto"
    $: micLevelPct = Math.min(100, Math.round($audioLevelStore * 100))
    $: clipping = listening && now - $audioClippedAt < 3000
    $: if ($audioLevelStore > 0 || !listening) heardAt = Date.now()
    $: silent = listening && now - heardAt > 8000
    $: pausedLeft = Math.max(0, Math.ceil(($autopilotPausedUntil - now) / 1000))
    $: selected = $liveDetections.find((d) => d.id === $selectedDetectionId) || $liveDetections[0] || null

    $: if (transcriptBox && ($liveTranscriptLines.length || $liveInterimText)) {
        queueMicrotask(() => {
            if (transcriptBox) transcriptBox.scrollTop = transcriptBox.scrollHeight
        })
    }

    let tick: ReturnType<typeof setInterval>
    onMount(() => {
        checkSpeechModel()
        tick = setInterval(() => (now = Date.now()), 1000)
    })
    onDestroy(() => clearInterval(tick))

    async function toggleListening() {
        statusMsg = ""
        if (listening) {
            SpeechToText.disable()
            listening = false
            return
        }
        if (!onlineEngine && $speechModel.ready === false) {
            statusMsg = "Offline speech model is not downloaded yet. Open Settings > AI to download."
            return
        }
        if ($autopilotMode === "off") setAutopilotMode("suggest")
        const res: any = await SpeechToText.enable().catch((err) => ({ ok: false, error: err?.message }))
        listening = !!res?.ok
        if (!listening) statusMsg = res?.error || "Could not start microphone."
    }

    function handleEndSession() {
        if (listening) {
            SpeechToText.disable()
            listening = false
        }
        const saved = endCurrentSermonSession()
        if (saved) {
            newToast(`Session saved (${saved.detections.length} verses)`)
            rightTab = "history"
        } else {
            newToast("Nothing to save yet.")
        }
    }

    async function handlePresent(item: LiveDetection) {
        const ok = await presentDetection(item)
        if (!ok) newToast(`Could not present ${item.reference}. Check Bible & output.`)
    }

    function onKeydown(e: KeyboardEvent) {
        if (e.ctrlKey || e.metaKey || e.altKey) return
        const el = e.target as HTMLElement | null
        const typing = !!el?.closest?.("input, textarea, select, [contenteditable]")
        const idx = detectionIndexForKey(e.key, $liveDetections.length, typing)
        if (idx >= 0) {
            e.preventDefault()
            void handlePresent($liveDetections[idx])
        }
    }

    const fmtTime = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })
    const fmtPct = (c: number) => `${Math.round(c * 100)}%`
</script>

<svelte:window on:keydown={onKeydown} />

<section class="sermon-root" data-testid="live-sermon-view" data-autopilot>
    <!-- Top Volunteer Control Bar -->
    <header class="control-bar">
        <div class="control-left">
            <button type="button" class="btn-primary" class:active={listening} data-testid="sermon-listen-toggle" on:click={toggleListening}>
                <span class="dot" class:live={listening}></span>
                {listening ? "Pause Listening" : "Start Listening"}
            </button>

            <div class="meter-wrap" title="Microphone level">
                <span class="meter-label">Mic</span>
                <div class="meter" class:clipping>
                    <div class="meter-fill" style="width: {micLevelPct}%"></div>
                </div>
            </div>

            <span class="badge engine" class:online={onlineEngine} data-testid="sermon-engine-badge">
                {engineLabel}
            </span>
        </div>

        <div class="control-right">
            <button
                type="button"
                class="btn-toggle"
                class:on={autoShow}
                role="switch"
                aria-checked={autoShow}
                data-testid="sermon-autoshow-toggle"
                on:click={() => setAutopilotMode(autoShow ? "suggest" : "auto")}
            >
                Auto-show certain: <strong>{autoShow ? "ON" : "OFF"}</strong>
            </button>

            {#if $heldVerseReturn}
                <button type="button" class="btn-return" data-testid="sermon-return-slide" on:click={returnToPreacherSlide}>
                    Back to {$heldVerseReturn.label} <kbd>Space</kbd>
                </button>
            {/if}

            <button type="button" class="btn-clear" data-testid="sermon-clear-output" on:click={clearOutputKeepHistory} title="Clear live screen (keeps detection history)">
                Clear Output
            </button>

            <button type="button" class="btn-toggle" data-testid="sermon-end-session" on:click={handleEndSession} title="Stop listening and archive this sermon to History">
                End Session
            </button>
        </div>
    </header>

    <!-- Status / Progressive Book Hint Strip -->
    {#if $progressiveBibleHint || statusMsg || clipping || silent || (listening && $inputMissing) || pausedLeft > 0}
        <div class="status-strip">
            {#if $progressiveBibleHint}
                <span class="hint-pill" data-testid="sermon-book-hint">
                    Looking up: <strong>{$progressiveBibleHint.label}</strong>…
                </span>
            {/if}
            {#if pausedLeft > 0}
                <span class="warn-pill">Auto-show paused {pausedLeft}s (manual override)</span>
            {/if}
            {#if clipping}<span class="warn-pill">Mic clipping — lower input gain</span>{/if}
            {#if silent}<span class="warn-pill">No sound detected — check mic or mixer</span>{/if}
            {#if listening && $inputMissing}<span class="warn-pill">Saved mic missing — using fallback input</span>{/if}
            {#if statusMsg}<span class="warn-pill">{statusMsg}</span>{/if}
        </div>
    {/if}

    <!-- Main 2-Column Workspace (fits 1366x768 cleanly) -->
    <div class="workspace">
        <!-- Left: Live Word-by-Word Transcript -->
        <div class="pane transcript-pane">
            <div class="pane-head">
                <h2>Live Transcript</h2>
                <span class="sub">Taglish &amp; English · refs highlighted</span>
            </div>
            <div class="transcript-body" bind:this={transcriptBox} data-testid="sermon-transcript">
                {#if !$liveTranscriptLines.length && !$liveInterimText}
                    <p class="empty">Press <strong>Start Listening</strong> to follow the sermon word by word. Works 100% offline with no time limit.</p>
                {:else}
                    {#each $liveTranscriptLines as line (line.id)}
                        <p class="t-line">
                            <span class="t-time">{fmtTime(line.at)}</span>
                            <span class="t-text">
                                {#each highlightTranscript(line.text) as seg}
                                    {#if seg.isRef}<mark class="ref-hl">{seg.text}</mark>{:else}{seg.text}{/if}
                                {/each}
                            </span>
                        </p>
                    {/each}
                    {#if $liveInterimText}
                        <p class="t-line interim">
                            <span class="t-time">live</span>
                            <span class="t-text">
                                {#each highlightTranscript($liveInterimText) as seg}
                                    {#if seg.isRef}<mark class="ref-hl">{seg.text}</mark>{:else}{seg.text}{/if}
                                {/each}
                            </span>
                        </p>
                    {/if}
                {/if}
            </div>
        </div>

        <!-- Right: Detected Verses + Preview / Queue -->
        <div class="right-stack">
            <div class="pane detections-pane">
                <div class="pane-head">
                    <h2>Detected Verses <span class="count">({$liveDetections.length})</span></h2>
                    <div class="head-actions">
                        <span class="sub">Keys <kbd>1</kbd>–<kbd>9</kbd> present</span>
                        {#if $liveDetections.length}
                            <button type="button" class="btn-ghost" on:click={clearDetectionHistory}>Clear list</button>
                        {/if}
                    </div>
                </div>

                <div class="detections-list" data-testid="sermon-detections">
                    {#if !$liveDetections.length}
                        <p class="empty">Spoken or quoted Bible verses appear here with honest confidence. Uncertain matches are never auto-presented.</p>
                    {:else}
                        {#each $liveDetections as det, i (det.id)}
                            <div
                                class="det-card"
                                class:selected={selected?.id === det.id}
                                class:uncertain={!det.certain}
                                data-testid="sermon-det-card"
                                on:click={() => selectedDetectionId.set(det.id)}
                                on:keydown={(e) => e.key === "Enter" && selectedDetectionId.set(det.id)}
                                role="button"
                                tabindex="0"
                            >
                                <div class="det-top">
                                    <div class="det-ref-row">
                                        {#if i < 9}<kbd class="key-badge">{i + 1}</kbd>{/if}
                                        <strong class="det-ref">{det.reference}</strong>
                                        <span class="conf" class:certain={det.certain} class:uncertain={!det.certain}>
                                            {fmtPct(det.confidence)} {det.certain ? "Certain" : "Uncertain"}
                                        </span>
                                        {#if det.status === "presented"}
                                            <span class="state-tag live">Presented</span>
                                        {:else if det.status === "queued"}
                                            <span class="state-tag queued">Queued</span>
                                        {/if}
                                    </div>
                                    <span class="det-time">{fmtTime(det.heardAt)}</span>
                                </div>

                                {#if det.verseText}
                                    <p class="det-text">{det.verseText}</p>
                                {/if}

                                <div class="det-actions">
                                    <button type="button" class="btn-act present" on:click|stopPropagation={() => handlePresent(det)}>Present</button>
                                    <button type="button" class="btn-act queue" on:click|stopPropagation={() => queueDetection(det)}>Queue</button>
                                </div>
                            </div>
                        {/each}
                    {/if}
                </div>
            </div>

            <!-- Bottom Right: Verse Preview & Queue -->
            <div class="pane bottom-pane">
                <div class="pane-head tabs-head">
                    <div class="tab-btns">
                        <button type="button" class="tab-btn" class:active={rightTab === "preview"} on:click={() => (rightTab = "preview")}>Verse Preview</button>
                        <button type="button" class="tab-btn" class:active={rightTab === "queue"} on:click={() => (rightTab = "queue")}>
                            Sermon Queue ({$liveSermonQueue.length})
                        </button>
                        <button type="button" class="tab-btn" class:active={rightTab === "history"} on:click={() => (rightTab = "history")}>
                            History ({$sermonSessions.length})
                        </button>
                    </div>
                    {#if rightTab === "queue" && $liveSermonQueue.length}
                        <button type="button" class="btn-ghost" on:click={clearQueue}>Clear queue</button>
                    {/if}
                </div>

                {#if rightTab === "preview"}
                    <div class="preview-body" data-testid="sermon-verse-preview">
                        {#if selected}
                            <div class="preview-ref">
                                <strong>{selected.reference}</strong>
                                <span class="conf" class:certain={selected.certain} class:uncertain={!selected.certain}>
                                    {fmtPct(selected.confidence)} {selected.certain ? "Certain" : "Check before presenting"}
                                </span>
                            </div>
                            <p class="preview-text">{selected.verseText || "Select Present to load this verse from the active Bible."}</p>
                            <div class="preview-actions">
                                <button type="button" class="btn-act present" on:click={() => handlePresent(selected)}>Present Now</button>
                                <button type="button" class="btn-act" on:click={() => bibleFastStep(-1, true)}>Prev Verse</button>
                                <button type="button" class="btn-act" on:click={() => bibleFastStep(1, true)}>Next Verse</button>
                            </div>
                        {:else}
                            <p class="empty">Click any detected verse to preview it here before presenting.</p>
                        {/if}
                    </div>
                {:else if rightTab === "queue"}
                    <div class="queue-body" data-testid="sermon-queue">
                        <div class="queue-filter-bar" role="tablist" aria-label="Queue filter">
                            <button type="button" role="tab" class="qf-btn" class:active={queueFilter === "all"} aria-selected={queueFilter === "all"} on:click={() => (queueFilter = "all")}>
                                All ({$liveSermonQueue.length})
                            </button>
                            <button type="button" role="tab" class="qf-btn" class:active={queueFilter === "scripture"} aria-selected={queueFilter === "scripture"} on:click={() => (queueFilter = "scripture")}>
                                Scriptures ({filterQueueItems($liveSermonQueue, "scripture").length})
                            </button>
                        </div>
                        {#if !visibleQueue.length}
                            <p class="empty">Click <strong>Queue</strong> on any detected verse to line it up for later in the sermon.</p>
                        {:else}
                            {#each visibleQueue as q (q.id)}
                                <div class="queue-row">
                                    <div class="queue-info">
                                        <strong>{q.reference}</strong>
                                        {#if q.verseText}<span class="queue-snippet">{q.verseText}</span>{/if}
                                    </div>
                                    <div class="queue-btns">
                                        <button type="button" class="btn-act present" on:click={() => handlePresent(q)}>Present</button>
                                        <button type="button" class="btn-ghost" on:click={() => removeQueued(q.id)}>Remove</button>
                                    </div>
                                </div>
                            {/each}
                        {/if}
                    </div>
                {:else}
                    <div class="queue-body" data-testid="sermon-history">
                        {#if !$sermonSessions.length}
                            <p class="empty">Click <strong>End Session</strong> after preaching to archive the transcript and export as MD, PDF, or Word.</p>
                        {:else}
                            {#each $sermonSessions as s (s.id)}
                                <div class="queue-row">
                                    <div class="queue-info">
                                        <strong>{s.title}</strong>
                                        <span class="queue-snippet">{s.detections.length} verses · {s.transcript.length} lines</span>
                                    </div>
                                    <div class="queue-btns">
                                        <button type="button" class="btn-act" on:click={() => exportSessionFile(s, "md")}>MD</button>
                                        <button type="button" class="btn-act" on:click={() => exportSessionFile(s, "pdf")}>PDF</button>
                                        <button type="button" class="btn-act" on:click={() => exportSessionFile(s, "doc")}>DOC</button>
                                        <button type="button" class="btn-ghost" on:click={() => deleteSermonSession(s.id)}>Delete</button>
                                    </div>
                                </div>
                            {/each}
                        {/if}
                    </div>
                {/if}
            </div>
        </div>
    </div>
</section>

<style>
    .sermon-root {
        display: flex;
        flex-direction: column;
        height: 100%;
        min-height: 0;
        background: var(--primary-darkest, #0c0d10);
        color: var(--text, #eef0f4);
        padding: 10px 12px;
        gap: 10px;
        box-sizing: border-box;
    }

    .control-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 10px;
        padding: 8px 12px;
        border-radius: 10px;
        background: var(--primary-darker, #14161b);
        border: 1px solid var(--line, #2a2e37);
    }

    .control-left,
    .control-right {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
    }

    .btn-primary {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        height: 36px;
        padding: 0 16px;
        border-radius: 8px;
        border: none;
        background: var(--secondary, #e04a32);
        color: #fff;
        font-weight: 700;
        font-size: 14px;
        cursor: pointer;
    }
    .btn-primary.active {
        background: #b91c1c;
    }

    .dot {
        width: 9px;
        height: 9px;
        border-radius: 50%;
        background: rgba(255, 255, 255, 0.45);
    }
    .dot.live {
        background: #4ade80;
        box-shadow: 0 0 8px #4ade80;
    }

    .meter-wrap {
        display: flex;
        align-items: center;
        gap: 6px;
    }
    .meter-label {
        font-size: 12px;
        opacity: 0.75;
        font-weight: 600;
    }
    .meter {
        width: 74px;
        height: 10px;
        border-radius: 99px;
        background: rgba(255, 255, 255, 0.1);
        overflow: hidden;
    }
    .meter-fill {
        height: 100%;
        background: #22c55e;
        transition: width 80ms linear;
    }
    .meter.clipping .meter-fill {
        background: #ef4444;
    }

    .badge.engine {
        font-size: 12px;
        font-weight: 600;
        padding: 4px 10px;
        border-radius: 99px;
        background: rgba(34, 197, 94, 0.14);
        color: #86efac;
        border: 1px solid rgba(34, 197, 94, 0.3);
    }
    .badge.engine.online {
        background: rgba(56, 189, 248, 0.14);
        color: #7dd3fc;
        border-color: rgba(56, 189, 248, 0.35);
    }

    .btn-toggle,
    .btn-clear,
    .btn-return {
        height: 34px;
        padding: 0 12px;
        border-radius: 8px;
        border: 1px solid var(--line, #2a2e37);
        background: var(--primary-lighter, #1e222a);
        color: var(--text, #eef0f4);
        font-size: 13px;
        cursor: pointer;
    }
    .btn-toggle.on {
        border-color: rgba(34, 197, 94, 0.5);
        background: rgba(34, 197, 94, 0.14);
    }
    .btn-return {
        border-color: rgba(56, 189, 248, 0.55);
        background: rgba(56, 189, 248, 0.18);
        font-weight: 600;
    }
    .btn-clear {
        border-color: rgba(239, 68, 68, 0.45);
        color: #fecaca;
    }

    .status-strip {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
        padding: 0 2px;
    }
    .hint-pill {
        font-size: 13px;
        padding: 4px 10px;
        border-radius: 6px;
        background: rgba(56, 189, 248, 0.16);
        color: #bae6fd;
        border: 1px solid rgba(56, 189, 248, 0.35);
    }
    .warn-pill {
        font-size: 12.5px;
        padding: 4px 10px;
        border-radius: 6px;
        background: rgba(245, 158, 11, 0.16);
        color: #fde68a;
        border: 1px solid rgba(245, 158, 11, 0.35);
    }

    .workspace {
        flex: 1;
        min-height: 0;
        display: grid;
        grid-template-columns: minmax(260px, 0.9fr) minmax(360px, 1.3fr);
        gap: 10px;
    }

    .right-stack {
        display: flex;
        flex-direction: column;
        min-height: 0;
        gap: 10px;
    }

    .pane {
        display: flex;
        flex-direction: column;
        min-height: 0;
        background: var(--primary-darker, #14161b);
        border: 1px solid var(--line, #2a2e37);
        border-radius: 10px;
        overflow: hidden;
    }
    .detections-pane {
        flex: 1.35;
    }
    .bottom-pane {
        flex: 0.75;
    }

    .pane-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 8px 12px;
        border-bottom: 1px solid var(--line, #2a2e37);
        background: rgba(255, 255, 255, 0.02);
    }
    .pane-head h2 {
        margin: 0;
        font-size: 14px;
        font-weight: 700;
        letter-spacing: 0.01em;
    }
    .count {
        opacity: 0.65;
        font-weight: 600;
    }
    .sub {
        font-size: 12px;
        opacity: 0.65;
    }
    .head-actions {
        display: flex;
        align-items: center;
        gap: 8px;
    }

    .transcript-body,
    .detections-list,
    .preview-body,
    .queue-body {
        flex: 1;
        min-height: 0;
        overflow-y: auto;
        padding: 10px 12px;
        display: flex;
        flex-direction: column;
        gap: 8px;
    }

    .empty {
        margin: 0;
        opacity: 0.68;
        font-size: 13.5px;
        line-height: 1.5;
        white-space: normal;
        overflow: visible;
        text-overflow: clip;
    }

    .t-line {
        margin: 0;
        display: grid;
        grid-template-columns: 58px 1fr;
        gap: 8px;
        font-size: 15px;
        line-height: 1.45;
    }
    .t-text {
        white-space: normal;
        overflow: visible;
        text-overflow: clip;
    }
    .t-line.interim {
        opacity: 0.8;
        font-style: italic;
    }
    .t-time {
        font-size: 11.5px;
        opacity: 0.5;
        padding-top: 3px;
        font-variant-numeric: tabular-nums;
    }
    .ref-hl {
        background: rgba(224, 74, 50, 0.28);
        color: #ffd7cf;
        padding: 1px 5px;
        border-radius: 4px;
        font-weight: 700;
    }

    .det-card {
        border: 1px solid var(--line, #2a2e37);
        border-radius: 8px;
        padding: 10px 12px;
        background: var(--primary-darkest, #0c0d10);
        display: flex;
        flex-direction: column;
        gap: 6px;
        cursor: pointer;
    }
    .det-card.selected {
        border-color: var(--secondary, #e04a32);
    }
    .det-card.uncertain {
        border-style: dashed;
    }

    .det-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
    }
    .det-ref-row {
        display: flex;
        align-items: center;
        gap: 7px;
        flex-wrap: wrap;
    }
    .det-ref {
        font-size: 16px;
        font-weight: 800;
    }
    .det-time {
        font-size: 11.5px;
        opacity: 0.6;
        font-variant-numeric: tabular-nums;
    }
    .det-text {
        margin: 0;
        font-size: 13.5px;
        line-height: 1.4;
        opacity: 0.88;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
    }

    .conf {
        font-size: 11.5px;
        font-weight: 700;
        padding: 2px 7px;
        border-radius: 99px;
    }
    .conf.certain {
        background: rgba(34, 197, 94, 0.16);
        color: #86efac;
    }
    .conf.uncertain {
        background: rgba(245, 158, 11, 0.18);
        color: #fde68a;
    }

    .state-tag {
        font-size: 11px;
        font-weight: 700;
        padding: 2px 7px;
        border-radius: 99px;
    }
    .state-tag.live {
        background: rgba(56, 189, 248, 0.2);
        color: #7dd3fc;
    }
    .state-tag.queued {
        background: rgba(168, 85, 247, 0.2);
        color: #d8b4fe;
    }

    .det-actions,
    .preview-actions,
    .queue-btns {
        display: flex;
        align-items: center;
        gap: 8px;
    }

    .btn-act {
        height: 30px;
        padding: 0 12px;
        border-radius: 6px;
        border: 1px solid var(--line, #2a2e37);
        background: var(--primary-lighter, #1e222a);
        color: var(--text, #eef0f4);
        font-size: 12.5px;
        font-weight: 600;
        cursor: pointer;
    }
    .btn-act.present {
        background: var(--secondary, #e04a32);
        border-color: var(--secondary, #e04a32);
        color: #fff;
    }
    .btn-ghost {
        background: transparent;
        border: none;
        color: var(--text, #eef0f4);
        opacity: 0.7;
        font-size: 12px;
        cursor: pointer;
        text-decoration: underline;
    }

    .tabs-head {
        padding: 4px 10px;
    }
    .tab-btns {
        display: flex;
        gap: 6px;
    }
    .tab-btn {
        height: 30px;
        padding: 0 10px;
        border: none;
        border-bottom: 2px solid transparent;
        background: transparent;
        color: var(--text, #eef0f4);
        opacity: 0.65;
        font-weight: 600;
        font-size: 13px;
        cursor: pointer;
    }
    .tab-btn.active {
        opacity: 1;
        border-bottom-color: var(--secondary, #e04a32);
    }

    .preview-ref {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 15px;
    }
    .preview-text {
        margin: 0;
        font-size: 15px;
        line-height: 1.5;
        color: var(--text, #eef0f4);
    }

    .queue-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 8px 10px;
        border-radius: 8px;
        background: var(--primary-darkest, #0c0d10);
        border: 1px solid var(--line, #2a2e37);
    }
    .queue-filter-bar {
        display: flex;
        gap: 6px;
        margin-bottom: 2px;
    }
    .qf-btn {
        height: 24px;
        padding: 0 10px;
        border-radius: 99px;
        border: 1px solid var(--line, #2a2e37);
        background: transparent;
        color: var(--text, #eef0f4);
        opacity: 0.7;
        font-size: 11.5px;
        font-weight: 600;
        cursor: pointer;
    }
    .qf-btn.active {
        opacity: 1;
        border-color: var(--secondary, #e04a32);
        background: rgba(224, 74, 50, 0.16);
    }
    .queue-info {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
    }
    .queue-snippet {
        font-size: 12px;
        opacity: 0.72;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    kbd {
        display: inline-block;
        padding: 1px 6px;
        border-radius: 4px;
        background: rgba(255, 255, 255, 0.1);
        border: 1px solid rgba(255, 255, 255, 0.16);
        font-size: 11px;
        font-family: inherit;
        font-weight: 700;
    }
    .key-badge {
        min-width: 18px;
        text-align: center;
    }
</style>
