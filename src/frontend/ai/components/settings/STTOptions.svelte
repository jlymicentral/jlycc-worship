<script lang="ts">
    import { onMount } from "svelte"
    import { Main } from "../../../../types/IPC/Main"
    import type { EngineStatus } from "../../../../types/ai/Ai"
    import { requestMain } from "../../../IPC/main"
    import { readClipboardText } from "../../../components/helpers/caretHelper"
    import Title from "../../../components/input/Title.svelte"
    import MaterialButton from "../../../components/inputs/MaterialButton.svelte"
    import MaterialToggleSwitch from "../../../components/inputs/MaterialToggleSwitch.svelte"
    import Tip from "../../../components/main/Tip.svelte"
    import { ai, aiSttStatus, mediaDownloads, settingsTab } from "../../../stores"
    import { SpeechToText } from "../../stt/stt"

    $: options = $ai.stt || {}
    $: geminiLiveEnabled = Boolean(options.geminiLiveEnabled)

    let geminiKeyInput = ""
    let hasGeminiKey = false
    let encryptionAvailable = true
    let keyNotice = ""
    let keyBusy = false

    onMount(async () => {
        const res = await requestMain(Main.AI_STT_KEY_STATUS).catch(() => null)
        if (res) {
            hasGeminiKey = Boolean(res.hasKey)
            encryptionAvailable = Boolean(res.encryptionAvailable)
        }
    })

    function toggleGeminiLive(checked: boolean) {
        updateValue("geminiLiveEnabled", checked)
        if ($aiSttStatus.state === "listening") SpeechToText.restartEngine()
    }

    async function pasteGeminiKey() {
        const text = await readClipboardText()
        if (text) geminiKeyInput = text
        keyNotice = text ? "" : "Nothing to paste."
    }

    async function saveGeminiKey(key: string) {
        keyBusy = true
        keyNotice = ""
        const res = await requestMain(Main.AI_STT_SET_KEY, { key }).catch(() => ({ ok: false, error: "Could not save key." }))
        keyBusy = false
        if (!res?.ok) {
            keyNotice = res?.error || "Could not save key."
            return
        }
        hasGeminiKey = Boolean(key.trim())
        geminiKeyInput = ""
        keyNotice = hasGeminiKey ? "API key saved securely." : "API key cleared."
        if (geminiLiveEnabled && $aiSttStatus.state === "listening") SpeechToText.restartEngine()
    }

    function updateValue(key: string, value: any) {
        ai.update((a) => {
            if (!a.stt) a.stt = {}
            a.stt[key] = value

            return a
        })
    }

    // STATUS

    let status: EngineStatus | null = null
    $: if (selectedEngine) getStatus()
    async function getStatus() {
        const result = await requestMain(Main.AI_GET_STATUS, { engineId: selectedEngine })
        status = result?.[selectedEngine] || null

        if (status?.ready) getMicrophones()
    }

    // update status every time a download finishes
    let downloadingCount = 0
    $: currentlyDownloading = $mediaDownloads
    $: if (!status?.ready && currentlyDownloading) {
        if (currentlyDownloading.size < downloadingCount) getStatus()
        downloadingCount = currentlyDownloading.size
    }

    // MICS

    // the mic button needs a chosen mic: auto select the SYSTEM default input (the first listed device can be e.g. a continuity iPhone)
    async function getMicrophones() {
        if (options.micDeviceId) return
        const deviceId = await SpeechToText.resolveMicDeviceId("")
        if (deviceId) updateValue("micDeviceId", deviceId)
    }

    function openListenSettings() {
        settingsTab.set("listen")
    }

    $: selectedEngine = $ai.stt?.engine || "nemotron"
</script>

<Title label="ai.transcription" icon="microphone" />

{#if !status?.ready}
    <Tip type="warning" value={status?.error || "No model available."} />
{/if}

<div class="gemini-live-box">
    <p class="gemini-hint">Microphone, input gain, language, translation and voice commands are in one place: Listen settings.</p>
    <MaterialButton variant="outlined" small on:click={openListenSettings}>Open Listen settings</MaterialButton>
</div>

<div class="gemini-live-box" data-testid="gemini-live-stt-settings">
    <MaterialToggleSwitch label="Online speech engine (Gemini Live — preaching)" checked={geminiLiveEnabled} defaultValue={false} on:change={(e) => toggleGeminiLive(Boolean(e.detail))} />
    <p class="gemini-hint">Optional. Improves English &amp; Filipino Bible verse detection using your own Gemini API key (~$0.67–$0.77 per 2 h service). Offline Nemotron stays the default and takes over automatically if offline.</p>
    {#if geminiLiveEnabled}
        <div class="key-row">
            <input type="password" autocomplete="off" placeholder={hasGeminiKey ? "Key saved securely — paste new key to replace" : "Paste your Gemini API key"} bind:value={geminiKeyInput} on:copy|preventDefault on:cut|preventDefault on:dragstart|preventDefault />
            <button type="button" class="paste-btn" aria-label="Paste Gemini API key" disabled={keyBusy} on:click={pasteGeminiKey}>Paste</button>
            <MaterialButton variant="contained" small disabled={keyBusy || !geminiKeyInput.trim()} on:click={() => saveGeminiKey(geminiKeyInput)}>Save key</MaterialButton>
            {#if hasGeminiKey}
                <MaterialButton variant="outlined" small disabled={keyBusy} on:click={() => saveGeminiKey("")}>Clear</MaterialButton>
            {/if}
        </div>
        {#if !encryptionAvailable}
            <Tip type="warning" value="OS keychain encryption is unavailable on this PC; keys cannot be stored in plaintext." />
        {/if}
        {#if keyNotice}<p class="gemini-notice">{keyNotice}</p>{/if}
    {/if}
</div>

<style>
    .gemini-live-box {
        margin-top: 12px;
        display: flex;
        flex-direction: column;
        gap: 6px;
    }
    .gemini-hint {
        font-size: 0.85em;
        opacity: 0.78;
        margin: 0;
    }
    .key-row {
        display: flex;
        gap: 8px;
        align-items: center;
    }
    .key-row input {
        flex: 1;
        min-width: 0;
        padding: 6px 8px;
        border-radius: 4px;
        border: 1px solid var(--primary-lighter);
        background: var(--primary-darkest);
        color: var(--text);
    }
    .paste-btn {
        padding: 6px 12px;
        border-radius: 4px;
        border: 1px solid var(--primary-lighter);
        background: var(--primary-lighter);
        color: var(--text);
        cursor: pointer;
    }
    .gemini-notice {
        font-size: 0.85em;
        opacity: 0.9;
        margin: 0;
    }
</style>
