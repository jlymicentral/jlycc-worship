<script lang="ts">
    import { onMount } from "svelte"
    import { Main } from "../../../../types/IPC/Main"
    import type { EngineStatus } from "../../../../types/ai/Ai"
    import { requestMain } from "../../../IPC/main"
    import { AudioMicrophone } from "../../../audio/audioMicrophone"
    import Title from "../../../components/input/Title.svelte"
    import MaterialButton from "../../../components/inputs/MaterialButton.svelte"
    import MaterialDropdown from "../../../components/inputs/MaterialDropdown.svelte"
    import MaterialToggleSwitch from "../../../components/inputs/MaterialToggleSwitch.svelte"
    import Tip from "../../../components/main/Tip.svelte"
    import { ai, aiSttStatus, mediaDownloads } from "../../../stores"
    import { SpeechToText, audioLevelStore } from "../../stt/stt"
    import { clampGainDb, evaluateMicTest, MIC_TEST_DURATION_MS } from "../../stt/audioControls"
    import { refreshAutopilotSongs } from "../../../components/drawer/bible/autopilot"
    import { getSermonLanguagePack, SERMON_LANGUAGE_PACKS } from "../../../components/drawer/bible/languagePacks"
    import { listenStore, updateListenConfig } from "../../../components/drawer/bible/listenStore"
    import type { ListenLanguage } from "../../../components/drawer/bible/listenDetector"

    $: options = $ai.stt || {}
    $: geminiLiveEnabled = Boolean(options.geminiLiveEnabled)

    let geminiKeyInput = ""
    let hasGeminiKey = false
    let encryptionAvailable = true
    let keyNotice = ""
    let micTesting = false
    let micTestSecsLeft = 0
    let micTestResult = ""
    let micTestTimer: ReturnType<typeof setInterval> | null = null

    $: noiseSuppression = Boolean($ai?.stt?.noiseSuppression)
    $: inputGainDb = clampGainDb(Number($ai?.stt?.inputGainDb ?? 0))
    $: customPhrases = $ai?.stt?.customVoicePhrases || {}
    $: followDecks = Boolean($ai?.stt?.followDecks)
    $: followReading = Boolean($ai?.stt?.followReading)
    $: sermonLanguage = $listenStore.config.language
    $: sermonLanguagePack = getSermonLanguagePack(sermonLanguage)
    const languagePackOptions = SERMON_LANGUAGE_PACKS.map((p) => ({ value: p.id, label: p.label }))

    function changeSermonLanguage(lang: string) {
        updateListenConfig({ language: lang as ListenLanguage })
    }

    function onGainInput(e: Event) {
        const el = e.target as HTMLInputElement | null
        changeInputGain(Number(el?.value ?? 0))
    }

    function onCustomPhraseInput(field: "nextVerse" | "prevVerse" | "nextSlide" | "prevSlide", e: Event) {
        const el = e.target as HTMLInputElement | null
        updateCustomPhrase(field, el?.value || "")
    }

    function toggleFollowDecks(checked: boolean) {
        updateValue("followDecks", checked)
        void refreshAutopilotSongs()
    }

    function updateCustomPhrase(field: "nextVerse" | "prevVerse" | "nextSlide" | "prevSlide", value: string) {
        updateValue("customVoicePhrases", { ...customPhrases, [field]: value })
    }

    function toggleNoiseSuppression(checked: boolean) {
        updateValue("noiseSuppression", checked)
        if ($aiSttStatus.state === "listening") void SpeechToText.restartCapture()
    }

    function changeInputGain(db: number) {
        const clamped = clampGainDb(db)
        updateValue("inputGainDb", clamped)
        SpeechToText.setInputGainDb(clamped)
    }

    async function toggleMicTest() {
        if (micTesting) {
            if (micTestTimer) clearInterval(micTestTimer)
            micTestTimer = null
            micTesting = false
            return
        }
        micTesting = true
        micTestResult = ""
        micTestSecsLeft = Math.round(MIC_TEST_DURATION_MS / 1000)
        const samples: number[] = []
        let clipped = false
        const unsub = SpeechToText.onAudioLevel((lvl) => {
            samples.push(lvl)
            if (lvl >= 0.98) clipped = true
        })
        const started = await SpeechToText.restartCapture()
        if (!started.ok) {
            unsub()
            micTesting = false
            micTestResult = started.error || "Could not access microphone."
            return
        }
        micTestTimer = setInterval(() => {
            micTestSecsLeft--
            if (micTestSecsLeft <= 0 || !micTesting) {
                if (micTestTimer) clearInterval(micTestTimer)
                micTestTimer = null
                unsub()
                if ($aiSttStatus.state !== "listening") SpeechToText.disable()
                micTesting = false
                micTestResult = evaluateMicTest(samples, clipped).message
            }
        }, 1000)
    }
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

    let microphones: { value: string; label: string }[] = []
    function getMicrophones() {
        AudioMicrophone.getList().then(async (devices) => {
            microphones = devices.map((device) => ({ value: device.deviceId, label: device.label }))

            // auto select the SYSTEM default input (the first listed device can be e.g. a continuity iPhone)
            if (!options.micDeviceId && devices.length) {
                const deviceId = await SpeechToText.resolveMicDeviceId("")
                if (deviceId) updateValue("micDeviceId", deviceId)
            }
        })
    }

    $: selectedEngine = $ai.stt?.engine || "nemotron"
</script>

<Title label="ai.transcription" icon="microphone" />

{#if status?.ready}
    <MaterialDropdown label="midi.input" options={microphones} value={options.micDeviceId || ""} on:change={(e) => updateValue("micDeviceId", e.detail)} />
{:else}
    <Tip type="warning" value={status?.error || "No model available."} />
{/if}

<div class="gemini-live-box" data-testid="sermon-language-packs">
    <MaterialDropdown
        label="Sermon language"
        options={languagePackOptions}
        value={sermonLanguage}
        on:change={(e) => changeSermonLanguage(e.detail)}
    />
    <p class="gemini-hint">{sermonLanguagePack.note}</p>
</div>

<div class="gemini-live-box" data-testid="audio-input-controls">
    <MaterialToggleSwitch
        label="Noise cancellation (microphone)"
        checked={noiseSuppression}
        defaultValue={false}
        on:change={(e) => toggleNoiseSuppression(Boolean(e.detail))}
    />
    <div class="key-row">
        <label for="stt-gain-slider">Input gain: <strong>{inputGainDb >= 0 ? `+${inputGainDb}` : inputGainDb} dB</strong></label>
        <input id="stt-gain-slider" type="range" min="-12" max="18" step="1" value={inputGainDb} on:input={onGainInput} />
        <button type="button" class="key-btn" on:click={toggleMicTest}>
            {micTesting ? `Testing (${micTestSecsLeft}s)...` : "20s Mic Test"}
        </button>
    </div>
    {#if micTestResult}<p class="gemini-hint">{micTestResult}</p>{/if}
</div>

<div class="gemini-live-box" data-testid="custom-voice-phrases">
    <MaterialToggleSwitch
        label="Follow sermon slide decks (not just songs)"
        checked={followDecks}
        defaultValue={false}
        on:change={(e) => toggleFollowDecks(Boolean(e.detail))}
    />
    <MaterialToggleSwitch
        label="Follow the reading (auto-advance to next verse)"
        checked={followReading}
        defaultValue={false}
        on:change={(e) => updateValue("followReading", Boolean(e.detail))}
    />
    <p class="gemini-hint"><strong>Custom voice phrases</strong> (comma-separated, e.g. "move on, tuloy"):</p>
    <div class="key-row">
        <input type="text" placeholder="Next verse phrases" aria-label="Next verse phrases" value={customPhrases.nextVerse || ""} on:input={(e) => onCustomPhraseInput("nextVerse", e)} />
        <input type="text" placeholder="Previous verse phrases" aria-label="Previous verse phrases" value={customPhrases.prevVerse || ""} on:input={(e) => onCustomPhraseInput("prevVerse", e)} />
    </div>
    <div class="key-row">
        <input type="text" placeholder="Next slide phrases" aria-label="Next slide phrases" value={customPhrases.nextSlide || ""} on:input={(e) => onCustomPhraseInput("nextSlide", e)} />
        <input type="text" placeholder="Previous slide phrases" aria-label="Previous slide phrases" value={customPhrases.prevSlide || ""} on:input={(e) => onCustomPhraseInput("prevSlide", e)} />
    </div>
</div>

<div class="gemini-live-box" data-testid="gemini-live-stt-settings">
    <MaterialToggleSwitch
        label="Online speech engine (Gemini Live — preaching)"
        checked={geminiLiveEnabled}
        defaultValue={false}
        on:change={(e) => toggleGeminiLive(Boolean(e.detail))}
    />
    <p class="gemini-hint">
        Optional. Improves Taglish/English Bible verse detection using your own Gemini API key (~$0.67–$0.77 per 2 h service). Offline Nemotron stays the default and takes over automatically if offline.
    </p>
    {#if geminiLiveEnabled}
        <div class="key-row">
            <input
                type="password"
                autocomplete="off"
                placeholder={hasGeminiKey ? "Key saved securely — paste new key to replace" : "Paste your Gemini API key"}
                bind:value={geminiKeyInput}
            />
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
    .gemini-notice {
        font-size: 0.85em;
        opacity: 0.9;
        margin: 0;
    }
</style>
