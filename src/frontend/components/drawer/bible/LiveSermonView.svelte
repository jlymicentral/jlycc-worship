<script lang="ts">
    import { onDestroy, onMount } from "svelte"
    import { audioClippedAt, audioLevelStore, inputMissing, SpeechToText } from "../../../ai/stt/stt"
    import { hotkeyOf } from "../../../utils/hotkey"
    import { activePopup, ai, aiSttStatus, outLocked, outputs, quickSearchActive } from "../../../stores"
    import { newToast } from "../../../utils/common"
    import { isOutCleared } from "../../helpers/output"
    import { clearedSlides, toggleClearSlide } from "../../output/clear"
    import { autopilotMode, autopilotPausedUntil, heldVerseReturn, progressiveBibleHint, returnToPreacherSlide, setAutopilotMode } from "./autopilot"
    import { pendingLearnOffer } from "./listenStore"
    import LearnMishearingChip from "./LearnMishearingChip.svelte"
    import { parseBibleQuery } from "../../../converters/bibleQuery"
    import { bibleFastEnter, bibleFastStep } from "./bibleFast"
    import {
        clearDetectionHistory,
        clearQueue,
        detectionIndexForKey,
        filterQueueItems,
        findVerse,
        highlightTranscript,
        liveDetections,
        liveInterimText,
        liveSermonQueue,
        liveTranscriptLines,
        presentDetection,
        queueDetection,
        removeQueued,
        searchVerses,
        selectedDetectionId,
        type LiveDetection,
        type QueueFilter
    } from "./liveSermon"
    import { Main } from "../../../../types/IPC/Main"
    import { requestMain } from "../../../IPC/main"
    import { isNearBottom, scrollToEnd } from "./scrollToEnd"
    import { checkSpeechModel, speechModel } from "./speechModel"
    import { makeSermonSlide } from "./sermonSlide"
    import { deleteSermonSession, endCurrentSermonSession, exportSessionFile, generateSermonNotes, sermonSessions } from "./sermonSession"

    let generatingNotesId = ""
    async function handleGenerateNotes(sessionId: string) {
        if (generatingNotesId) return
        generatingNotesId = sessionId
        try {
            const res = await generateSermonNotes(sessionId, async ({ systemPrompt, prompt }) => {
                const reply = await requestMain(Main.AI_LLM_COMPLETE, {
                    providerId: "auto",
                    options: { systemPrompt, prompt, temperature: 0.3, maxTokens: 900 }
                }, undefined, 60000)
                return { ok: Boolean(reply?.text?.trim()) && !reply?.error, text: reply?.text, error: reply?.error }
            })
            if (res.ok) newToast("AI sermon notes ready — export as PDF or Word.")
            else newToast(res.error || "Could not generate sermon notes.")
        } catch (err: any) {
            newToast(err?.message || "Could not generate sermon notes.")
        } finally {
            generatingNotesId = ""
        }
    }

    let statusMsg = ""
    let now = Date.now()
    let heardAt = Date.now()
    let rightTab: "preview" | "queue" | "history" | "search" = "preview"
    let results: LiveDetection[] = []
    let searching = false
    $: slideCleared = isOutCleared("slide", $outputs)
    $: canShowAgain = slideCleared && !!$clearedSlides
    let queueFilter: QueueFilter = "all"
    let quickRef = ""
    let transcriptBox: HTMLDivElement | null = null
    let stickToBottom = true
    function onTranscriptScroll() {
        if (transcriptBox) stickToBottom = isNearBottom(transcriptBox)
    }
    $: visibleQueue = filterQueueItems($liveSermonQueue, queueFilter)

    async function submitQuickRef() {
        const ref = quickRef.trim()
        if (!ref) return
        if (!parseBibleQuery(ref)) return runSearch(ref)
        const ok = await bibleFastEnter(ref, true, true)
        if (ok) {
            quickRef = ""
            newToast(`Live: ${ref}`)
        } else {
            newToast(`Could not find "${ref}". Try e.g. John 3:16`)
        }
    }

    async function runSearch(query: string) {
        rightTab = "search"
        results = []
        searching = true
        try {
            const found = await searchVerses(query)
            if (query === quickRef.trim()) results = found
        } finally {
            searching = false
        }
    }

    // a reference goes straight to the queue; words are searched first so the operator picks one
    async function addToQueue() {
        const ref = quickRef.trim()
        if (!ref) return
        if (!parseBibleQuery(ref)) return runSearch(ref)
        const verse = await findVerse(ref)
        if (!verse) return newToast(`Could not find "${ref}". Try e.g. John 3:16`)
        queueDetection(verse)
        quickRef = ""
        rightTab = "queue"
    }

    $: listening = $aiSttStatus.state === "listening"
    $: onlineEngine = Boolean($ai?.stt?.geminiLiveEnabled)
    $: engineLabel = onlineEngine ? "Online · Gemini Live (+ Offline backup)" : "Offline · Unlimited (0 tokens)"
    $: autoShow = $autopilotMode === "auto"
    $: micLevelPct = Math.min(100, Math.round($audioLevelStore * 100))
    $: clipping = listening && now - $audioClippedAt < 3000
    $: if ($audioLevelStore > 0 || !listening) heardAt = Date.now()
    $: silent = listening && now - heardAt > 8000
    $: pausedLeft = Math.max(0, Math.ceil(($autopilotPausedUntil - now) / 1000))
    $: selected = $liveDetections.find((d) => d.id === $selectedDetectionId) || $liveDetections[0] || null

    $: if (transcriptBox && stickToBottom && ($liveTranscriptLines || $liveInterimText)) {
        scrollToEnd(transcriptBox)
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
            return
        }
        if (!onlineEngine && $speechModel.ready === false) {
            statusMsg = "Offline speech model is not downloaded yet. Open Settings > AI to download."
            return
        }
        if ($autopilotMode === "off") setAutopilotMode("suggest")
        const res: any = await SpeechToText.enable().catch((err) => ({ ok: false, error: err?.message }))
        if (!res?.ok) statusMsg = res?.error || "Could not start microphone."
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
        const hot = hotkeyOf(e)
        if (!hot) return
        const el = e.target as HTMLElement | null
        const typing = !!el?.closest?.("input, textarea, select, [contenteditable]")
        const modalOpen = Boolean($activePopup || $quickSearchActive)
        const idx = detectionIndexForKey(hot, $liveDetections.length, typing, modalOpen)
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

            <button type="button" class="btn-clear" data-testid="sermon-clear-output" disabled={$outLocked || (slideCleared && !$clearedSlides)} on:click={toggleClearSlide} title={canShowAgain ? "Show the last verse or slide again [C]" : "Clear the verse or slide, keep the background [C]"}>
                {canShowAgain ? "Show again" : "Clear Output"}
            </button>

            <button type="button" class="btn-toggle" data-testid="sermon-end-session" on:click={handleEndSession} title="Stop listening and archive this sermon to History">
                End Session
            </button>
        </div>
    </header>

    <!-- Status / Progressive Book Hint Strip -->
    {#if $pendingLearnOffer || $progressiveBibleHint || statusMsg || clipping || silent || (listening && $inputMissing) || pausedLeft > 0}
        <div class="status-strip">
            <LearnMishearingChip inline />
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
                <span class="sub">English &amp; Filipino · refs highlighted</span>
            </div>
            <div class="transcript-body" bind:this={transcriptBox} on:scroll={onTranscriptScroll} data-testid="sermon-transcript">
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
                            <button type="button" class="btn-ghost make-slide" title="Add this line to the service as a slide" on:click={() => makeSermonSlide(line.text)}>Make slide</button>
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
                        <span class="sub">Keys <kbd>Alt+1</kbd>–<kbd>Alt+9</kbd> present</span>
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

            <!-- Bottom Right: Quick Lookup + Verse Preview / Queue / History -->
            <div class="pane bottom-pane">
                <form class="quick-lookup" on:submit|preventDefault={submitQuickRef}>
                    <input
                        type="text"
                        bind:value={quickRef}
                        placeholder="Search verse: Romans 8:28 (Enter = live) or words"
                        aria-label="Verse search"
                    />
                    <button type="button" class="btn-act queue" data-testid="sermon-search-queue" on:click={addToQueue}>+ Queue</button>
                    <button type="submit" class="btn-act present">Go Live</button>
                </form>
                <div class="pane-head tabs-head">
                    <div class="tab-btns">
                        <button type="button" class="tab-btn" class:active={rightTab === "preview"} on:click={() => (rightTab = "preview")}>Verse Preview</button>
                        <button type="button" class="tab-btn" class:active={rightTab === "queue"} on:click={() => (rightTab = "queue")}>
                            Sermon Queue ({$liveSermonQueue.length})
                        </button>
                        <button type="button" class="tab-btn" class:active={rightTab === "history"} on:click={() => (rightTab = "history")}>
                            History ({$sermonSessions.length})
                        </button>
                        {#if rightTab === "search"}
                            <button type="button" class="tab-btn active">Search</button>
                        {/if}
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
                {:else if rightTab === "search"}
                    <div class="queue-body" data-testid="sermon-search-results">
                        {#each results as verse (verse.id)}
                            <div class="queue-row">
                                <div class="queue-info">
                                    <strong>{verse.reference}</strong>
                                    <span class="queue-snippet" title={verse.verseText}>{verse.verseText}</span>
                                </div>
                                <div class="queue-btns">
                                    <button type="button" class="btn-act present" on:click={() => handlePresent(verse)}>Present</button>
                                    <button type="button" class="btn-act queue" on:click={() => queueDetection(verse)}>{$liveSermonQueue.some((q) => q.key === verse.key) ? "Queued" : "+ Queue"}</button>
                                </div>
                            </div>
                        {:else}
                            <p class="empty">{searching ? "Searching…" : "No verse found. Try other words, or a reference like John 3:16."}</p>
                        {/each}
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
                                        <span class="queue-snippet">{s.detections.length} verses · {s.transcript.length} lines{s.notes ? " · AI notes ready" : ""}</span>
                                    </div>
                                    <div class="queue-btns">
                                        <button
                                            type="button"
                                            class="btn-act"
                                            data-testid="sermon-ai-notes"
                                            disabled={generatingNotesId === s.id}
                                            on:click={() => handleGenerateNotes(s.id)}
                                        >
                                            {generatingNotesId === s.id ? "Writing…" : s.notes ? "Refresh Notes" : "AI Notes"}
                                        </button>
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
        background: var(--bg-base, #0b0e14);
        color: var(--text, #f1f5f9);
        padding: 12px;
        gap: 10px;
        box-sizing: border-box;
    }

    .control-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 10px;
        padding: 9px 14px;
        border-radius: 12px;
        background: var(--bg-panel, #121620);
        border: 1px solid var(--line, rgba(255, 255, 255, 0.075));
    }

    .control-left,
    .control-right {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
    }

    .btn-primary {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        height: 34px;
        padding: 0 14px;
        border-radius: 8px;
        border: none;
        background: linear-gradient(135deg, #14b8a6 0%, #2dd4bf 100%);
        color: #042f2e;
        font-weight: 700;
        font-size: 13px;
        letter-spacing: -0.01em;
        cursor: pointer;
        box-shadow: 0 2px 10px rgba(45, 212, 191, 0.22);
    }
    .btn-primary.active {
        background: rgba(244, 63, 94, 0.2);
        border: 1px solid rgba(244, 63, 94, 0.55);
        color: #fda4af;
        box-shadow: none;
    }

    .dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: rgba(4, 47, 46, 0.45);
    }
    .dot.live {
        background: #10b981;
        box-shadow: 0 0 8px #10b981;
    }

    .meter-wrap {
        display: flex;
        align-items: center;
        gap: 6px;
    }
    .meter-label {
        font-size: 11.5px;
        color: var(--text-muted, #94a3b8);
        font-weight: 600;
    }
    .meter {
        width: 78px;
        height: 8px;
        border-radius: 99px;
        background: rgba(255, 255, 255, 0.08);
        border: 1px solid var(--primary-lighter);
        overflow: hidden;
    }
    .meter-fill {
        height: 100%;
        background: linear-gradient(90deg, #10b981 0%, #2dd4bf 70%, #f59e0b 100%);
        transition: width 80ms linear;
    }
    .meter.clipping .meter-fill {
        background: #f43f5e;
    }

    .badge.engine {
        font-size: 11.5px;
        font-weight: 600;
        padding: 4px 10px;
        border-radius: 99px;
        background: rgba(45, 212, 191, 0.12);
        color: #2dd4bf;
        border: 1px solid rgba(45, 212, 191, 0.28);
    }
    .badge.engine.online {
        background: rgba(16, 185, 129, 0.14);
        color: #34d399;
        border-color: rgba(16, 185, 129, 0.35);
    }

    .btn-toggle,
    .btn-clear,
    .btn-return {
        height: 32px;
        padding: 0 11px;
        border-radius: 8px;
        border: 1px solid var(--line-strong, rgba(255, 255, 255, 0.14));
        background: var(--bg-elevated, #181d2a);
        color: var(--text, #f1f5f9);
        font-size: 12.5px;
        font-weight: 500;
        cursor: pointer;
    }
    .btn-toggle.on {
        border-color: rgba(16, 185, 129, 0.45);
        background: rgba(16, 185, 129, 0.14);
        color: #6ee7b7;
    }
    .btn-return {
        border-color: rgba(45, 212, 191, 0.45);
        background: rgba(45, 212, 191, 0.14);
        color: #5eead4;
        font-weight: 600;
    }
    .btn-clear {
        border-color: rgba(244, 63, 94, 0.4);
        color: #fda4af;
    }

    .status-strip {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
        padding: 0 2px;
    }
    .hint-pill {
        font-size: 12.5px;
        padding: 4px 10px;
        border-radius: 7px;
        background: rgba(45, 212, 191, 0.14);
        color: #5eead4;
        border: 1px solid rgba(45, 212, 191, 0.3);
    }
    .warn-pill {
        font-size: 12px;
        padding: 4px 10px;
        border-radius: 7px;
        background: rgba(245, 158, 11, 0.14);
        color: #fcd34d;
        border: 1px solid rgba(245, 158, 11, 0.32);
    }

    .workspace {
        flex: 1;
        min-height: 0;
        display: grid;
        grid-template-columns: minmax(260px, 0.92fr) minmax(360px, 1.28fr);
        grid-template-rows: minmax(0, 1fr);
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
        background: var(--bg-panel, #121620);
        border: 1px solid var(--line, rgba(255, 255, 255, 0.075));
        border-radius: 12px;
        overflow: hidden;
    }
    .detections-pane {
        flex: 1.3;
    }
    .bottom-pane {
        flex: 0.8;
    }

    .quick-lookup {
        display: flex;
        gap: 8px;
        padding: 8px 12px;
        border-bottom: 1px solid var(--line, rgba(255, 255, 255, 0.075));
        background: rgba(255, 255, 255, 0.015);
    }
    .quick-lookup input {
        flex: 1;
        min-width: 0;
        height: 30px;
        padding: 0 10px;
        border-radius: 7px;
        border: 1px solid var(--line-strong, rgba(255, 255, 255, 0.14));
        background: var(--bg-base, #0b0e14);
        color: var(--text, #f1f5f9);
        font-size: 12.5px;
    }
    .quick-lookup input:focus {
        outline: none;
        border-color: var(--secondary, #2dd4bf);
    }

    .pane-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 9px 14px;
        border-bottom: 1px solid var(--line, rgba(255, 255, 255, 0.075));
        background: rgba(255, 255, 255, 0.015);
    }
    .pane-head h2 {
        margin: 0;
        font-size: 13.5px;
        font-weight: 600;
        letter-spacing: -0.015em;
    }
    .count {
        color: var(--text-muted, #94a3b8);
        font-weight: 500;
        font-variant-numeric: tabular-nums;
    }
    .sub {
        font-size: 11.5px;
        color: var(--text-muted, #94a3b8);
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
        padding: 12px 14px;
        display: flex;
        flex-direction: column;
        gap: 9px;
    }

    .empty {
        margin: 0;
        color: var(--text-muted, #94a3b8);
        font-size: 13px;
        line-height: 1.5;
        white-space: normal;
        overflow: visible;
        text-overflow: clip;
    }

    .t-line {
        margin: 0;
        flex-shrink: 0;
        display: grid;
        grid-template-columns: 58px 1fr auto;
        gap: 8px;
        padding: 8px 10px;
        border-radius: 10px;
        background: rgba(255, 255, 255, 0.03);
        border: 1px solid rgba(255, 255, 255, 0.06);
        font-size: 14px;
        line-height: 1.5;
    }
    .transcript-body > .t-line:first-child {
        margin-top: auto;
    }
    .t-text {
        white-space: normal;
        overflow: visible;
        text-overflow: clip;
    }
    .t-line.interim {
        opacity: 0.78;
        font-style: italic;
    }
    .t-time {
        font-size: 11px;
        color: var(--text-subtle, #64748b);
        padding-top: 3px;
        font-variant-numeric: tabular-nums;
    }
    .ref-hl {
        background: rgba(45, 212, 191, 0.16);
        color: #5eead4;
        padding: 1px 6px;
        border-radius: 5px;
        font-weight: 600;
    }

    .det-card {
        border: 1px solid var(--line, rgba(255, 255, 255, 0.075));
        border-radius: 10px;
        padding: 11px 13px;
        background: var(--bg-elevated, #181d2a);
        display: flex;
        flex-direction: column;
        gap: 7px;
        cursor: pointer;
    }
    .det-card:hover {
        border-color: var(--line-strong, rgba(255, 255, 255, 0.14));
    }
    .det-card.selected {
        border-color: rgba(45, 212, 191, 0.55);
        box-shadow: 0 0 0 1px rgba(45, 212, 191, 0.18);
    }
    .det-card.uncertain {
        border-color: rgba(245, 158, 11, 0.35);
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
        font-size: 15px;
        font-weight: 700;
        letter-spacing: -0.015em;
    }
    .det-time {
        font-size: 11px;
        color: var(--text-subtle, #64748b);
        font-variant-numeric: tabular-nums;
    }
    .det-text {
        margin: 0;
        font-size: 13px;
        line-height: 1.45;
        color: #cbd5e1;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
    }

    .conf {
        font-size: 11px;
        font-weight: 600;
        padding: 2px 8px;
        border-radius: 99px;
        font-variant-numeric: tabular-nums;
    }
    .conf.certain {
        background: rgba(16, 185, 129, 0.16);
        color: #34d399;
    }
    .conf.uncertain {
        background: rgba(245, 158, 11, 0.16);
        color: #fbbf24;
    }

    .state-tag {
        font-size: 10.5px;
        font-weight: 700;
        padding: 2px 7px;
        border-radius: 99px;
        text-transform: uppercase;
        letter-spacing: 0.03em;
    }
    .state-tag.live {
        background: #10b981;
        color: #042f2e;
    }
    .state-tag.queued {
        background: rgba(45, 212, 191, 0.18);
        color: #5eead4;
    }

    .det-actions,
    .preview-actions,
    .queue-btns button,
    .quick-lookup button {
        white-space: nowrap;
    }
    .btn-clear:disabled {
        opacity: 0.45;
        cursor: default;
    }
    .queue-btns {
        display: flex;
        align-items: center;
        gap: 7px;
    }

    .btn-act {
        height: 29px;
        padding: 0 11px;
        border-radius: 7px;
        border: 1px solid var(--line-strong, rgba(255, 255, 255, 0.14));
        background: var(--bg-panel, #121620);
        color: var(--text, #f1f5f9);
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
    }
    .btn-act:hover {
        background: var(--bg-hover, #202738);
    }
    .btn-act.present {
        background: rgba(45, 212, 191, 0.18);
        border-color: rgba(45, 212, 191, 0.45);
        color: #5eead4;
    }
    .btn-act.present:hover {
        background: #2dd4bf;
        border-color: #2dd4bf;
        color: #042f2e;
    }
    .btn-ghost {
        background: transparent;
        border: none;
        color: var(--text-muted, #94a3b8);
        font-size: 12px;
        cursor: pointer;
        text-decoration: underline;
    }

    .tabs-head {
        padding: 4px 12px;
    }
    .tab-btns {
        display: flex;
        gap: 8px;
    }
    .tab-btn {
        height: 30px;
        padding: 0 8px;
        border: none;
        border-bottom: 2px solid transparent;
        background: transparent;
        color: var(--text-muted, #94a3b8);
        font-weight: 600;
        font-size: 12.5px;
        cursor: pointer;
    }
    .tab-btn.active {
        color: var(--text, #f1f5f9);
        border-bottom-color: var(--secondary, #2dd4bf);
    }

    .preview-ref {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 14.5px;
    }
    .preview-text {
        margin: 0;
        font-size: 14px;
        line-height: 1.5;
        color: #e2e8f0;
    }

    .queue-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 8px 11px;
        border-radius: 9px;
        background: var(--bg-elevated, #181d2a);
        border: 1px solid var(--line, rgba(255, 255, 255, 0.075));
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
        border: 1px solid var(--line-strong, rgba(255, 255, 255, 0.14));
        background: transparent;
        color: var(--text-muted, #94a3b8);
        font-size: 11.5px;
        font-weight: 600;
        cursor: pointer;
    }
    .qf-btn.active {
        color: #5eead4;
        border-color: rgba(45, 212, 191, 0.5);
        background: rgba(45, 212, 191, 0.14);
    }
    .queue-info {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
    }
    .queue-snippet {
        font-size: 12px;
        color: var(--text-muted, #94a3b8);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    kbd {
        display: inline-block;
        padding: 1px 6px;
        border-radius: 4px;
        background: rgba(255, 255, 255, 0.08);
        border: 1px solid rgba(255, 255, 255, 0.14);
        font-size: 11px;
        font-family: inherit;
        font-weight: 600;
    }
    .key-badge {
        min-width: 20px;
        text-align: center;
        color: var(--text-muted, #94a3b8);
    }
    .make-slide {
        flex-shrink: 0;
        align-self: flex-start;
        margin-left: auto;
        opacity: 0.5;
    }
    .t-line:hover .make-slide,
    .make-slide:focus-visible {
        opacity: 1;
    }
</style>
