<script lang="ts">
    import { onMount } from "svelte"
    import { Main } from "../../../../types/IPC/Main"
    import { requestMain } from "../../../IPC/main"
    import { SpeechToText } from "../../../ai/stt/stt"
    import { aiSttStatus } from "../../../stores"
    import { sttLanguage, type ListenLanguage } from "./listenDetector"
    import { WHISPER_MODELS } from "./listenModels"
    import { ingestTranscript, listenStore, toggleListenPanel, updateListenConfig } from "./listenStore"

    let mics: Array<{ deviceId: string; label: string }> = []
    let micError = ""
    let sttStatus = "Checking local STT engine…"
    let testInput = "turn to John chapter three verse sixteen"
    let testResult = ""

    $: cfg = $listenStore.config
    $: selectedModel = WHISPER_MODELS.find((m) => m.id === cfg.modelId) || WHISPER_MODELS[1]

    async function loadMics() {
        try {
            if (!navigator?.mediaDevices?.enumerateDevices) {
                micError = "Microphone enumeration unavailable in this environment."
                return
            }
            const devices = await navigator.mediaDevices.enumerateDevices()
            mics = devices
                .filter((d) => d.kind === "audioinput")
                .map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Microphone ${i + 1}` }))
        } catch (err: any) {
            micError = err?.message || "Could not list microphones."
        }
    }

    async function checkSttStatus() {
        try {
            const st = await requestMain(Main.AI_GET_STATUS, undefined)
            const keys = Object.keys(st || {})
            if (keys.length === 0) {
                sttStatus = "No offline STT model installed yet. Live mic detection requires whisper.cpp binary + model."
            } else {
                const ready = keys.filter((k) => st[k]?.ready)
                sttStatus = ready.length > 0 ? `Ready: ${ready.join(", ")}` : "Offline STT model not installed or not ready."
            }
        } catch {
            sttStatus = "Offline STT status unavailable (whisper.cpp binary/model not detected)."
        }
    }

    function onLanguageChange(e: Event) {
        const val = (e.currentTarget as HTMLSelectElement).value as ListenLanguage
        const changed = sttLanguage(val) !== sttLanguage(cfg.language)
        updateListenConfig({ language: val })
        if (changed && $aiSttStatus.state === "listening") SpeechToText.restartEngine()
    }

    function onModelChange(e: Event) {
        const val = (e.currentTarget as HTMLSelectElement).value as "tiny" | "base" | "small"
        updateListenConfig({ modelId: val })
    }

    function runTestPhrase() {
        const hit = ingestTranscript(testInput)
        testResult = hit ? `Detected: ${hit.reference} (${Math.round(hit.confidence * 100)}%)` : "No confident verse detected."
    }

    onMount(() => {
        loadMics()
        checkSttStatus()
    })
</script>

<div class="listen-settings">
    <div class="ls-head">
        <div>
            <div class="ls-title">Listen (Offline Bible Verse Detection)</div>
            <div class="ls-sub">{sttStatus}</div>
        </div>
        <button type="button" class="ls-btn primary" on:click={() => toggleListenPanel(true)}>Open Listen Panel</button>
    </div>

    <div class="ls-card">
        <div class="ls-card-title">Mode &amp; Safety</div>
        <label class="ls-check">
            <input
                type="checkbox"
                checked={cfg.alwaysAsk}
                on:change={(e) => updateListenConfig({ alwaysAsk: e.currentTarget.checked, autoPreview: e.currentTarget.checked ? false : cfg.autoPreview })}
            />
            <span>Always ask before showing (recommended — popup with Show / Skip)</span>
        </label>
        <label class="ls-check">
            <input
                type="checkbox"
                checked={cfg.autoPreview}
                disabled={cfg.alwaysAsk}
                on:change={(e) => updateListenConfig({ autoPreview: e.currentTarget.checked })}
            />
            <span>Optional auto-send to Preview when Always Ask is OFF (never Live)</span>
        </label>
    </div>

    <div class="ls-card">
        <div class="ls-card-title">Audio Input &amp; Language</div>
        <div class="ls-row">
            <label class="ls-field">
                <span>Microphone</span>
                <select value={cfg.micDeviceId} on:change={(e) => updateListenConfig({ micDeviceId: e.currentTarget.value })}>
                    <option value="">Default system microphone</option>
                    {#each mics as mic (mic.deviceId)}
                        <option value={mic.deviceId}>{mic.label}</option>
                    {/each}
                </select>
            </label>
            <label class="ls-field">
                <span>Language</span>
                <select value={cfg.language} on:change={onLanguageChange}>
                    <option value="both">English + Tagalog (Taglish)</option>
                    <option value="en">English only</option>
                    <option value="tl">Tagalog only</option>
                    <option value="es">Spanish only</option>
                    <option value="en-es">English + Spanish</option>
                </select>
            </label>
        </div>
        {#if micError}
            <div class="ls-warn">{micError}</div>
        {/if}
    </div>

    <div class="ls-card">
        <div class="ls-card-title">Offline Speech Model (whisper.cpp)</div>
        <label class="ls-field">
            <span>Model size</span>
            <select value={cfg.modelId} on:change={onModelChange}>
                {#each WHISPER_MODELS as m (m.id)}
                    <option value={m.id}>{m.label} (~{m.sizeMb} MB)</option>
                {/each}
            </select>
        </label>
        <div class="ls-warn">{selectedModel.sizeWarning}</div>
        <div class="ls-hash">SHA-256: <code>{selectedModel.sha256}</code></div>
    </div>

    <div class="ls-card">
        <div class="ls-card-title">Offline Phrase Test (no mic required)</div>
        <div class="ls-test-row">
            <input type="text" bind:value={testInput} placeholder="e.g. buksan natin ang Juan kabanata tatlo talata labing anim" />
            <button type="button" class="ls-btn" on:click={runTestPhrase}>Detect</button>
        </div>
        {#if testResult}
            <div class="ls-result">{testResult}</div>
        {/if}
    </div>
</div>

<style>
    .listen-settings {
        display: flex;
        flex-direction: column;
        gap: 12px;
        padding: 12px 14px;
        overflow-y: auto;
        font-size: 0.9em;
    }

    .ls-head {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 12px;
        padding-bottom: 8px;
        border-bottom: 1px solid var(--primary-lighter);
    }

    .ls-title {
        font-weight: 700;
        font-size: 1.05em;
    }

    .ls-sub {
        color: var(--text-muted, #94a3b8);
        font-size: 0.84em;
        margin-top: 2px;
    }

    .ls-card {
        background: var(--primary-darker);
        border: 1px solid var(--primary-lighter);
        border-radius: 6px;
        padding: 10px 12px;
        display: flex;
        flex-direction: column;
        gap: 8px;
    }

    .ls-card-title {
        font-weight: 600;
        font-size: 0.92em;
    }

    .ls-row {
        display: flex;
        gap: 10px;
        flex-wrap: wrap;
    }

    .ls-field {
        display: flex;
        flex-direction: column;
        gap: 4px;
        flex: 1;
        min-width: 180px;
        font-size: 0.84em;
    }

    .ls-field select,
    .ls-test-row input {
        background: var(--primary-darkest);
        color: var(--text);
        border: 1px solid var(--primary-lighter);
        border-radius: 4px;
        padding: 6px 8px;
        font-size: 0.95em;
        width: 100%;
    }

    .ls-check {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 0.88em;
        cursor: pointer;
    }

    .ls-warn {
        color: #fde68a;
        font-size: 0.82em;
    }

    .ls-hash {
        font-size: 0.76em;
        color: var(--text-muted, #94a3b8);
        word-break: break-all;
    }

    .ls-hash code {
        background: var(--primary-darkest);
        padding: 2px 5px;
        border-radius: 3px;
    }

    .ls-test-row {
        display: flex;
        gap: 6px;
    }

    .ls-result {
        font-size: 0.86em;
        color: #86efac;
        font-weight: 600;
    }

    .ls-btn {
        background: var(--primary-darkest);
        color: var(--text);
        border: 1px solid var(--primary-lighter);
        border-radius: 4px;
        padding: 6px 12px;
        cursor: pointer;
        font-weight: 600;
        white-space: nowrap;
    }

    .ls-btn.primary {
        background: #2563eb;
        border-color: #2563eb;
        color: #fff;
    }
</style>
