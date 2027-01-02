<script lang="ts">
    import { onDestroy, onMount } from "svelte"
    import { Main } from "../../../../types/IPC/Main"
    import { requestMain } from "../../../IPC/main"
    import { SpeechToText, audioClippedAt, audioLevelStore, resolveSttEngine } from "../../../ai/stt/stt"
    import { clampGainDb, evaluateMicTest, MIC_TEST_DURATION_MS } from "../../../ai/stt/audioControls"
    import { ai, aiSttStatus, drawerTabsData, scriptures } from "../../../stores"
    import MaterialToggleSwitch from "../../inputs/MaterialToggleSwitch.svelte"
    import { setDrawerTabData } from "../../helpers/historyHelpers"
    import { autopilotMode, refreshAutopilotSongs, setAutopilotMode, type AutopilotMode } from "./autopilot"
    import { getSermonLanguagePack, SERMON_LANGUAGE_PACKS } from "./languagePacks"
    import { sttLanguage, type ListenLanguage } from "./listenDetector"
    import { ingestTranscript, learnedMishearings, listenStore, removeLearnedWord, toggleListenPanel, updateListenConfig } from "./listenStore"
    import { isOnlineApiBible } from "./apiBibleAdapter"
    import { ensureBundledBibles } from "./scripture"

    const MODES: { id: AutopilotMode; label: string; note: string }[] = [
        { id: "auto", label: "Auto", note: "Puts spoken verses on the screen by itself." },
        { id: "suggest", label: "Manual", note: "Only suggests. Press F7 to show." },
        { id: "off", label: "Off", note: "Ignores speech (F9). For this session only." }
    ]
    type PhraseField = "nextVerse" | "prevVerse" | "nextSlide" | "prevSlide"
    const PHRASES: { id: PhraseField; label: string }[] = [
        { id: "nextVerse", label: "Next verse phrases" },
        { id: "prevVerse", label: "Previous verse phrases" },
        { id: "nextSlide", label: "Next slide phrases" },
        { id: "prevSlide", label: "Previous slide phrases" }
    ]

    let mics: Array<{ deviceId: string; label: string }> = []
    let micError = ""
    let sttStatus = "Checking local speech engine…"
    let testInput = "turn to John chapter three verse sixteen"
    let testResult = ""
    let micTesting = false
    let micTestSecsLeft = 0
    let micTestResult = ""
    let micTestTimer: ReturnType<typeof setInterval> | null = null
    let unsubLevel = () => {}

    $: cfg = $listenStore.config
    $: options = $ai.stt || {}
    $: inputGainDb = clampGainDb(Number(options.inputGainDb ?? 0))
    $: phrases = options.customVoicePhrases || {}
    // same choice the verse display uses: the Bible tab's translation, else the first installed one
    $: bibles = Object.entries($scriptures).filter(([id, b]) => !b.api || isOnlineApiBible(id))
    $: activeTab = $drawerTabsData.scripture?.activeSubTab || ""
    $: translation = bibles.some(([id]) => id === activeTab) ? activeTab : bibles[0]?.[0] || ""

    function updateStt(key: string, value: any) {
        ai.update((a: any) => ({ ...a, stt: { ...(a.stt || {}), [key]: value } }))
    }

    async function loadMics() {
        try {
            if (!navigator?.mediaDevices?.enumerateDevices) {
                micError = "Microphone enumeration unavailable in this environment."
                return
            }
            const devices = await navigator.mediaDevices.enumerateDevices()
            mics = devices.filter((d) => d.kind === "audioinput" && d.deviceId !== "default").map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Microphone ${i + 1}` }))
        } catch (err: any) {
            micError = err?.message || "Could not list microphones."
        }
    }

    async function checkSttStatus() {
        const engineId = resolveSttEngine()
        const result = await requestMain(Main.AI_GET_STATUS, { engineId }).catch(() => null)
        const status = result?.[engineId]
        sttStatus = status?.ready ? "Speech engine ready." : status?.error || "Speech engine not ready. Download the model from Autopilot."
    }

    function onMicChange(e: Event) {
        updateStt("micDeviceId", (e.currentTarget as HTMLSelectElement).value)
        // with AI on, the floating button restarts the capture itself
        if (!$ai.enabled && $aiSttStatus.state === "listening") void SpeechToText.restartCapture()
    }

    function toggleNoiseSuppression(checked: boolean) {
        updateStt("noiseSuppression", checked)
        if ($aiSttStatus.state === "listening") void SpeechToText.restartCapture()
    }

    function onGainInput(e: Event) {
        const db = clampGainDb(Number((e.currentTarget as HTMLInputElement).value))
        updateStt("inputGainDb", db)
        SpeechToText.setInputGainDb(db)
    }

    function onLanguageChange(e: Event) {
        const val = (e.currentTarget as HTMLSelectElement).value as ListenLanguage
        const changed = sttLanguage(val) !== sttLanguage(cfg.language)
        updateListenConfig({ language: val })
        if (changed && $aiSttStatus.state === "listening") SpeechToText.restartEngine()
    }

    function toggleFollowDecks(checked: boolean) {
        updateStt("followDecks", checked)
        void refreshAutopilotSongs()
    }

    // stops the test timer and, unless speech is being listened to, releases the microphone
    function endMicTest() {
        if (micTestTimer) clearInterval(micTestTimer)
        micTestTimer = null
        micTesting = false
        unsubLevel()
        if ($aiSttStatus.state !== "listening") SpeechToText.disable()
    }

    async function toggleMicTest() {
        if (micTesting) return endMicTest()
        micTesting = true
        micTestResult = ""
        micTestSecsLeft = Math.round(MIC_TEST_DURATION_MS / 1000)
        const samples: number[] = []
        let clipped = false
        unsubLevel = SpeechToText.onAudioLevel((lvl) => {
            samples.push(lvl)
            if (lvl >= 0.98) clipped = true
        })
        const started = await SpeechToText.restartCapture()
        if (!micTesting) return
        if (!started.ok) {
            endMicTest()
            micTestResult = ("error" in started && started.error) || "Could not access microphone."
            return
        }
        micTestTimer = setInterval(() => {
            micTestSecsLeft--
            if (micTestSecsLeft > 0) return
            endMicTest()
            micTestResult = evaluateMicTest(samples, clipped).message
        }, 1000)
    }

    function runTestPhrase() {
        const hit = ingestTranscript(testInput)
        testResult = hit ? `Detected: ${hit.reference} (${Math.round(hit.confidence * 100)}%)` : "No confident verse detected."
    }

    onMount(() => {
        loadMics()
        checkSttStatus()
        void ensureBundledBibles()
    })
    onDestroy(() => {
        if (micTesting) endMicTest()
    })
</script>

<div class="listen-settings" data-testid="listen-settings">
    <div class="ls-head">
        <div>
            <div class="ls-title">Listen (Offline Bible Verse Detection)</div>
            <div class="ls-sub">{sttStatus}</div>
        </div>
        <button type="button" class="ls-btn primary" on:click={() => toggleListenPanel(true)}>Open Listen Panel</button>
    </div>

    <div class="ls-card" role="radiogroup" aria-label="Verse display">
        <div class="ls-card-title">Verse display</div>
        {#each MODES as m (m.id)}
            <label class="ls-check">
                <input type="radio" name="listen-mode" value={m.id} checked={$autopilotMode === m.id} on:change={() => setAutopilotMode(m.id)} />
                <span><b>{m.label}</b>: {m.note}</span>
            </label>
        {/each}
    </div>

    <div class="ls-card">
        <div class="ls-card-title">Translation &amp; Language</div>
        <div class="ls-row">
            <label class="ls-field">
                <span>Bible translation</span>
                <select value={translation} disabled={!bibles.length} on:change={(e) => setDrawerTabData("scripture", e.currentTarget.value)}>
                    {#each bibles as [id, bible] (id)}
                        <option value={id}>{bible.customName || bible.name}</option>
                    {/each}
                </select>
            </label>
            <label class="ls-field">
                <span>Sermon language</span>
                <select value={cfg.language} on:change={onLanguageChange}>
                    {#each SERMON_LANGUAGE_PACKS as p (p.id)}
                        <option value={p.id}>{p.label}</option>
                    {/each}
                </select>
            </label>
        </div>
        <div class="ls-sub">{getSermonLanguagePack(cfg.language).note}</div>
    </div>

    <div class="ls-card" data-testid="audio-input-controls">
        <div class="ls-card-title">Microphone</div>
        <label class="ls-field">
            <span>Input</span>
            <select value={options.micDeviceId || ""} on:change={onMicChange}>
                <option value="">Default system microphone</option>
                {#each mics as mic (mic.deviceId)}
                    <option value={mic.deviceId}>{mic.label}</option>
                {/each}
            </select>
        </label>
        {#if micError}
            <div class="ls-warn">{micError}</div>
        {/if}
        <div class="ls-test-row">
            <label for="stt-gain-slider">Input gain: <strong>{inputGainDb >= 0 ? `+${inputGainDb}` : inputGainDb} dB</strong></label>
            <input id="stt-gain-slider" type="range" min="-12" max="18" step="1" value={inputGainDb} on:input={onGainInput} />
            <button type="button" class="ls-btn" on:click={toggleMicTest}>{micTesting ? `Stop test (${micTestSecsLeft}s)` : "20s Mic Test"}</button>
        </div>
        <div class="ls-meter" class:clipping={Date.now() - $audioClippedAt < 3000} role="meter" aria-label="Input level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round($audioLevelStore * 100))}>
            <div style="width: {Math.min(100, Math.round($audioLevelStore * 100))}%" />
        </div>
        <div class="ls-sub">{micTestResult || "The meter moves while listening or testing."}</div>
        <MaterialToggleSwitch label="Noise cancellation (microphone)" checked={Boolean(options.noiseSuppression)} defaultValue={false} on:change={(e) => toggleNoiseSuppression(Boolean(e.detail))} />
    </div>

    <div class="ls-card" data-testid="custom-voice-phrases">
        <div class="ls-card-title">Voice commands</div>
        <div class="ls-sub">Built in: "next verse", "previous verse", "next slide", "previous slide", "in Tagalog", "in King James" (switches translation; it must be installed).</div>
        <div class="ls-sub">Your own phrases, comma-separated (e.g. "move on, tuloy"). A single word needs 5 letters or more.</div>
        <div class="ls-row">
            {#each PHRASES as p (p.id)}
                <label class="ls-field">
                    <span>{p.label}</span>
                    <input type="text" value={phrases[p.id] || ""} on:input={(e) => updateStt("customVoicePhrases", { ...phrases, [p.id]: e.currentTarget.value })} />
                </label>
            {/each}
        </div>
        <MaterialToggleSwitch label="Follow the reading (auto-advance to next verse)" checked={Boolean(options.followReading)} defaultValue={false} on:change={(e) => updateStt("followReading", Boolean(e.detail))} />
        <MaterialToggleSwitch label="Follow sermon slide decks (not just songs)" checked={Boolean(options.followDecks)} defaultValue={false} on:change={(e) => toggleFollowDecks(Boolean(e.detail))} />
    </div>

    <div class="ls-card">
        <div class="ls-card-title">Typed phrase test (no mic required)</div>
        <div class="ls-test-row">
            <input type="text" bind:value={testInput} aria-label="Test phrase" placeholder="e.g. buksan natin ang Juan kabanata tatlo talata labing anim" />
            <button type="button" class="ls-btn" on:click={runTestPhrase}>Detect</button>
        </div>
        {#if testResult}
            <div class="ls-result">{testResult}</div>
        {/if}
        <label class="ls-check">
            <input
                type="checkbox"
                checked={cfg.alwaysAsk}
                on:change={(e) => updateListenConfig({ alwaysAsk: e.currentTarget.checked, autoPreview: e.currentTarget.checked ? false : cfg.autoPreview })}
            />
            <span>Listen panel: always ask before showing (popup with Show / Skip)</span>
        </label>
        <label class="ls-check">
            <input type="checkbox" checked={cfg.autoPreview} disabled={cfg.alwaysAsk} on:change={(e) => updateListenConfig({ autoPreview: e.currentTarget.checked })} />
            <span>Listen panel: auto-send to Preview when not asking (never Live)</span>
        </label>
    </div>

    <div class="ls-card" data-testid="learned-mishearings">
        <div class="ls-card-title">Learned mishearings</div>
        {#if $learnedMishearings.length === 0}
            <div class="ls-sub">None saved yet. When a heard book is missed and you search it manually, Listen will offer to remember it.</div>
        {:else}
            {#each $learnedMishearings as entry (entry.word)}
                <div class="ls-test-row">
                    <span style="flex: 1">“{entry.word}” → <b>{entry.bookName}</b></span>
                    <button type="button" class="ls-btn" on:click={() => removeLearnedWord(entry.word)}>Remove</button>
                </div>
            {/each}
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
        flex: 1;
        min-height: 0;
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
        flex-shrink: 0;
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
    .ls-field input,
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

    .ls-meter {
        height: 8px;
        background: var(--primary-darkest);
        border: 1px solid var(--primary-lighter);
        border-radius: 4px;
        overflow: hidden;
    }

    .ls-meter div {
        height: 100%;
        background: #1e8e3e;
        transition: width 0.1s linear;
    }

    .ls-meter.clipping div {
        background: #d93025;
    }

    .ls-test-row {
        display: flex;
        align-items: center;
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
