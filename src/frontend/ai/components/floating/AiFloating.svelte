<script lang="ts">
    import { onDestroy } from "svelte"
    import { fade } from "svelte/transition"
    import MaterialButton from "../../../components/inputs/MaterialButton.svelte"
    import MaterialToggleSwitch from "../../../components/inputs/MaterialToggleSwitch.svelte"
    import Tabs from "../../../components/main/Tabs.svelte"
    import { get } from "svelte/store"
    import { activePage, activePopup, ai, aiSmartAction, aiSttStatus, language, mediaDownloads, settingsTab, sttTempDisabled, sttTranscript } from "../../../stores"
    import { newToast } from "../../../utils/common"
    import { outputLive } from "../../../utils/updateStatus"
    import { reportFailure } from "../../failureStore"
    import { audioLevelStore, resolveSttEngine, SpeechToText } from "../../stt/stt"
    import AiChat from "./AiChat.svelte"
    import AiRing from "./AiRing.svelte"
    import AiTranscription from "./AiTranscription.svelte"
    import AiVisual from "./AiVisual.svelte"
    import SmartAction from "./SmartAction.svelte"
    import { clampOrbPos, loadOrbPos, saveOrbPos } from "./orbPosition"

    let state: "loading" | "inactive" | "error" | "listening" | "processing" = "loading"

    // Active tab state
    let activeTab: "transcription" | "chat" = "transcription"
    $: tabs = {
        transcription: { name: "ai.transcription", icon: "microphone" }
    }

    let isOpen = false
    function toggleExpand() {
        // close any visible actions
        aiSmartAction.set(null)

        setTimeout(() => (isOpen = !isOpen))

        if (!$sttTempDisabled) enableListening()
    }

    // try to enable every time a download finishes
    let downloadingCount = 0
    $: currentlyDownloading = $mediaDownloads
    $: if (state !== "listening" && currentlyDownloading) {
        if (currentlyDownloading.size < downloadingCount) enableListening()
        downloadingCount = currentlyDownloading.size
    }

    // word confirmation animation updates
    let wordConfirmTick = 0
    let wordConfirmDurationMs = 260
    let previousWordCount = -1
    let burstWords = 0
    let burstTimer: NodeJS.Timeout | null = null
    $: updateWordConfirmation($sttTranscript.finalized, $sttTranscript.unprocessed)

    function updateWordConfirmation(finalizedText: string, unprocessedText: string) {
        const fullText = (finalizedText + (finalizedText && unprocessedText ? " " : "") + unprocessedText).trim()
        const nextCount = countRegisteredWords(fullText)

        if (previousWordCount < 0) {
            previousWordCount = nextCount
            return
        }

        const newWords = nextCount - previousWordCount
        previousWordCount = nextCount
        if (newWords <= 0) return

        burstWords += newWords
        if (!burstTimer) {
            // merge nearby rapid words
            burstTimer = setTimeout(flushWordPulseBurst, 120)
        }
    }

    function flushWordPulseBurst() {
        const wordsInBurst = burstWords
        burstWords = 0
        burstTimer = null
        if (!wordsInBurst) return

        wordConfirmDurationMs = Math.min(800, 260 + Math.max(0, wordsInBurst - 1) * 120)
        wordConfirmTick += 1
    }

    function countRegisteredWords(text: string) {
        const words = text.match(/\S+/g)
        return words?.length || 0
    }

    // STATE & SYNCHRONIZATION
    $: isEnabled = $ai.enabled
    $: micDeviceId = $ai.stt?.micDeviceId

    let lastMic = ""
    let lastEngine = ""

    $: engineId = resolveEngineId($ai.stt?.engine, $language)
    function resolveEngineId(explicit: string | undefined, _locale: string): string {
        return explicit || resolveSttEngine()
    }

    let sessionToken = 0
    $: syncSession(isEnabled, micDeviceId, engineId, $sttTempDisabled)
    async function syncSession(enabled: boolean | undefined, mic: string | undefined, engine: string, tempDisabled: boolean) {
        const currentLock = ++sessionToken
        const shouldBeActive = Boolean(enabled && mic && !tempDisabled)
        const micChanged = (mic || "") !== lastMic
        const engineChanged = engine !== lastEngine

        if (shouldBeActive) {
            const isCurrentlyActive = state === "listening" || state === "processing" || state === "loading"
            if (isCurrentlyActive && !micChanged && !engineChanged) return

            const wasInactive = state === "inactive"
            state = "loading"

            lastMic = mic || ""
            lastEngine = engine

            if (wasInactive) {
                const result = await SpeechToText.enable()
                if (currentLock !== sessionToken || result.aborted) return
                state = result.ok ? "listening" : "error"
            } else {
                const capture = micChanged ? await SpeechToText.restartCapture() : { ok: true }
                if (currentLock !== sessionToken || capture.aborted) return

                const engineResult = engineChanged ? await SpeechToText.restartEngine() : { ok: true }
                if (currentLock !== sessionToken || engineResult.aborted) return

                if (!capture.ok || !engineResult.ok) state = "error"
                else state = "listening"
            }
            return
        }

        lastMic = mic || ""
        lastEngine = engine

        if (state !== "inactive") {
            SpeechToText.disable()
            if (currentLock === sessionToken) {
                state = "inactive"
            }
        }
    }

    $: if (state === "listening" && $aiSttStatus.state === "error") {
        state = "error"
        SpeechToText.stopCapture()
        if (!$ai.showOrb && !isOpen) {
            const msg = $aiSttStatus.message || "Speech recognition stopped unexpectedly."
            reportFailure("mic", "Microphone or speech error", msg)
            // H4: Never interrupt a live service with a modal; show a toast while live
            if (get(outputLive)) newToast(`Mic error: ${msg}`)
            else activePopup.set("something_failed")
        }
    }

    $: audioLevel = $audioLevelStore

    onDestroy(() => {
        if (burstTimer) clearTimeout(burstTimer)
        if (state !== "inactive") SpeechToText.disable()
    })

    // LISTEN TOGGLE
    function toggleListening(enable?: boolean) {
        const turnOn = enable === undefined ? !isListening : enable
        if (turnOn) {
            if (isListening) return
            sttTempDisabled.set(false)
        } else {
            if (!isListening && state === "inactive") return
            sttTempDisabled.set(true)
        }
    }

    $: isListening = state === "listening"
    $: isStarting = state === "processing"

    async function enableListening() {
        if ($sttTempDisabled || isStarting || !isEnabled || !micDeviceId) return
        if (isListening) return

        const result = await SpeechToText.enable()
        if (result.aborted) return
        if (isEnabled && micDeviceId && !$sttTempDisabled) state = result.ok ? "listening" : "error"
    }

    // DRAG (closed orb only): a press without movement still toggles via AiVisual's click
    const DRAG_THRESHOLD = 4
    const viewport = () => ({ width: window.innerWidth, height: window.innerHeight })
    let orbPos = clampOrbPos(loadOrbPos(window.localStorage), viewport())
    let dragging = false
    let suppressClick = false

    function onOrbPointerDown(e: PointerEvent) {
        if (isOpen || e.button !== 0) return
        const start = { x: e.clientX, y: e.clientY, ...orbPos }
        suppressClick = false

        const move = (ev: PointerEvent) => {
            const dx = ev.clientX - start.x
            const dy = ev.clientY - start.y
            if (!dragging && Math.hypot(dx, dy) < DRAG_THRESHOLD) return
            dragging = true
            orbPos = clampOrbPos({ right: start.right - dx, bottom: start.bottom - dy }, viewport())
        }
        const up = () => {
            window.removeEventListener("pointermove", move)
            window.removeEventListener("pointerup", up)
            window.removeEventListener("pointercancel", up)
            if (!dragging) return
            dragging = false
            suppressClick = true // the click that follows a drag must not open the modal
            saveOrbPos(window.localStorage, orbPos)
        }
        window.addEventListener("pointermove", move)
        window.addEventListener("pointerup", up)
        window.addEventListener("pointercancel", up)
    }

    function onOrbClickCapture(e: MouseEvent) {
        if (!suppressClick) return
        suppressClick = false
        e.stopPropagation()
        e.preventDefault()
    }

    function openSettings() {
        isOpen = false
        settingsTab.set("ai")
        activePage.set("settings")
    }
</script>

<svelte:window on:keydown={(e) => isOpen && e.key === "Escape" && toggleExpand()} on:resize={() => (orbPos = clampOrbPos(orbPos, viewport()))} />

{#if isOpen}
    <div class="backdrop" on:mousedown|self={toggleExpand} transition:fade={{ duration: 250 }}></div>
{/if}

{#if !isOpen && state !== "inactive"}
    <SmartAction />
{/if}

<!-- hidden unless asked for; the component stays mounted because it runs the listening session and the suggestion popup -->
{#if $ai.showOrb || isOpen}
    <!-- capture-phase click only swallows the click that ends a drag; keyboard users use the inner button -->
    <!-- svelte-ignore a11y-click-events-have-key-events -->
    <div class="speech-widget {isOpen ? 'is-open' : 'is-closed'}" class:dragging style={isOpen ? "" : `right: ${orbPos.right}px; bottom: ${orbPos.bottom}px;`} on:pointerdown={onOrbPointerDown} on:click|capture={onOrbClickCapture}>
        <AiRing {state} {audioLevel} borderRadius={isOpen ? "20px" : "50%"} opacity={state === "inactive" || isOpen ? 0.8 : 0.4} fill {wordConfirmTick} {wordConfirmDurationMs}>
            {#if !isOpen}
                <AiVisual {state} on:click={toggleExpand} />
            {:else}
                <div class="modal-view" transition:fade={{ duration: 100 }}>
                    <div class="card-header">
                        <Tabs {tabs} bind:active={activeTab} />

                        <div class="headerActions">
                            {#if activeTab === "transcription"}
                                <MaterialToggleSwitch label="" checked={isListening} disabled={state !== "inactive" && state !== "listening"} style="margin-right: 5px;" on:change={() => toggleListening()} small />
                            {/if}

                            <MaterialButton icon="settings" title="menu.settings" style="padding: 10px;" on:click={openSettings} />

                            <MaterialButton class="popup-close" icon="close" iconSize={1.2} title="actions.close" style="padding: 8px;" on:click={toggleExpand} />
                        </div>
                    </div>

                    {#if activeTab === "transcription"}
                        <AiTranscription {state} />
                    {:else if activeTab === "chat"}
                        <AiChat />
                    {/if}
                </div>
            {/if}
        </AiRing>
    </div>
{/if}

<style>
    .backdrop {
        position: fixed;
        inset: 0;
        background: rgba(0, 0, 0, 0.65);
        backdrop-filter: blur(8px);
        z-index: 5000;
    }

    .speech-widget {
        position: fixed;
        z-index: 5000;
        font-family:
            system-ui,
            -apple-system,
            sans-serif;
        transition:
            top 0.4s cubic-bezier(0.16, 1, 0.3, 1),
            left 0.4s cubic-bezier(0.16, 1, 0.3, 1),
            right 0.4s cubic-bezier(0.16, 1, 0.3, 1),
            bottom 0.4s cubic-bezier(0.16, 1, 0.3, 1),
            width 0.4s cubic-bezier(0.16, 1, 0.3, 1),
            height 0.4s cubic-bezier(0.16, 1, 0.3, 1),
            transform 0.4s cubic-bezier(0.16, 1, 0.3, 1);
    }

    /* right/bottom come from the inline style (draggable, see orbPosition.ts) */
    .speech-widget.is-closed {
        touch-action: none;
        width: 62px;
        height: 62px;
        transform: translate(0, 0);
    }
    .speech-widget.dragging {
        transition: none;
        cursor: grabbing;
    }
    .speech-widget.is-open {
        bottom: 50%;
        right: 50%;
        transform: translate(50%, 50%);
        width: 560px;
        height: 400px;
        max-width: 90vw;
        max-height: 85vh;
    }

    .modal-view {
        display: flex;
        flex-direction: column;
        height: 100%;
    }

    .card-header {
        padding: 5px 10px 5px 15px;
        display: flex;
        justify-content: space-between;
        align-items: center;
        border-bottom: 1px solid #1e293b;
        background-color: rgb(0 0 0 / 0.1);
    }

    .card-header :global(.tabs) {
        background-color: transparent;
    }
    .card-header :global(.tabs button) {
        padding: 8px 12px;
    }
    .card-header :global(.tabs button.isActive) {
        background-color: rgb(0 0 0 / 0.15) !important;
    }

    .headerActions {
        display: flex;
        align-items: center;
        gap: 2px;
    }
</style>
