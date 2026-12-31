<script lang="ts">
    import { onDestroy, onMount } from "svelte"
    import { OUTPUT } from "../../../../types/Channels"
    import type { AiKeyStatus } from "../../../../types/ai/Ai"
    import { Main } from "../../../../types/IPC/Main"
    import AiKeyCards from "../../../ai/components/popups/AiKeyCards.svelte"
    import { refreshAiKeyStatus } from "../../../ai/llm/llmManager"
    import { evaluateMicTest, MIC_TEST_DURATION_MS } from "../../../ai/stt/audioControls"
    import { SpeechToText } from "../../../ai/stt/stt"
    import { setActiveScripture } from "../../../converters/bible"
    import { requestMain, sendMain } from "../../../IPC/main"
    import { activePopup, activeScripture, ai, aiSttStatus, dataPath, dictionary, guideActive, language, notFound, outputs, popupData, scriptures, timeFormat } from "../../../stores"
    import { createData } from "../../../utils/createData"
    import { getLanguageList, setLanguage, translateText } from "../../../utils/language"
    import { send } from "../../../utils/request"
    import { toggleOutputs } from "../../helpers/output"
    import Icon from "../../helpers/Icon.svelte"
    import T from "../../helpers/T.svelte"
    import HRule from "../../input/HRule.svelte"
    import InputRow from "../../input/InputRow.svelte"
    import MaterialButton from "../../inputs/MaterialButton.svelte"
    import MaterialDropdown from "../../inputs/MaterialDropdown.svelte"
    import MaterialFolderPicker from "../../inputs/MaterialFolderPicker.svelte"
    import MaterialToggleSwitch from "../../inputs/MaterialToggleSwitch.svelte"
    import { pickExternalDisplay, type DisplayInfo } from "../../settings/externalDisplay"
    import BibleCatalog from "./BibleCatalog.svelte"
    import { clampStep, formatDisplayLabel, isReopenMode, listInstalledBibles, nextStep, pickPrimaryOutputId, prevStep, SETUP_WIZARD_STEPS } from "./setupWizard"

    let stepIndex = 0
    const reopen = isReopenMode($popupData)
    $: currentStep = SETUP_WIZARD_STEPS[stepIndex]
    $: isLastStep = stepIndex === SETUP_WIZARD_STEPS.length - 1

    // Step 2: Bible
    let showCatalog = false
    $: installedBibles = listInstalledBibles($scriptures, $notFound.bible)
    $: bibleOptions = installedBibles.map((b) => ({ value: b.id, label: b.abbreviation ? `${b.name} (${b.abbreviation})` : b.name }))

    // Step 3: Mic test
    let micDevices: { value: string; label: string }[] = []
    let selectedMicId = ""
    let micLevel = 0
    let micTesting = false
    let micTestSecsLeft = 0
    let micTestResult = ""
    let micTestTimer: ReturnType<typeof setInterval> | null = null
    let micLevelUnsub: (() => void) | null = null

    // Step 4: Output screen
    let displays: DisplayInfo[] = []
    let displaysLoaded = false
    $: primaryOutputId = pickPrimaryOutputId($outputs)
    $: currentOutput = primaryOutputId ? $outputs[primaryOutputId] : null
    $: externalDisplay = displays.length > 1 ? pickExternalDisplay(displays) : null

    // Step 5: AI keys
    let keyStatus: AiKeyStatus = { google: false, openrouter: false, anthropic: false, openai: false, connected: false, hasPaidKey: false, encryptionAvailable: true }

    onMount(() => {
        if (!$dataPath) sendMain(Main.DATA_PATH)
        selectedMicId = $ai?.stt?.micDeviceId || ""

        if (!reopen) {
            const locale = navigator.language
            const use12Hour = Intl.DateTimeFormat(locale, { hour: "numeric" }).resolvedOptions().hour12
            if (use12Hour === true) timeFormat.set("12")
        }

        void loadMicDevices()
        void loadDisplays()
        void refreshKeys()
    })

    onDestroy(stopMicTest)

    function goToStep(index: number) {
        const target = clampStep(index)
        if (currentStep.id === "mic" && SETUP_WIZARD_STEPS[target].id !== "mic") {
            stopMicTest()
        }
        stepIndex = target
        if (SETUP_WIZARD_STEPS[target].id === "mic") void loadMicDevices()
        if (SETUP_WIZARD_STEPS[target].id === "output") void loadDisplays()
        if (SETUP_WIZARD_STEPS[target].id === "ai") void refreshKeys()
    }

    function finish() {
        stopMicTest()
        if (!reopen) {
            requestMain(Main.GET_PATHS, undefined, (a) => (a ? createData(a) : null))
            sendMain(Main.REFRESH_SHOWS)
            guideActive.set(true)
        }
        popupData.set({})
        activePopup.set(null)
    }

    function closeReopen() {
        stopMicTest()
        popupData.set({})
        activePopup.set(null)
    }

    function restore() {
        stopMicTest()
        popupData.set({ back: "initialize" })
        activePopup.set("restore")
    }

    $: languageText = translateText("settings.language", $dictionary)
    $: languageLabel = `${languageText}${languageText === "Language" ? "" : "/Language"}`

    function updateDataPath(e: any) {
        const oldPath = $dataPath
        const newPath = e.detail
        sendMain(Main.UPDATE_DATA_PATH, { newPath, oldPath })
        dataPath.set(newPath)
    }

    // Step 3: Mic helpers
    async function loadMicDevices() {
        if (!navigator?.mediaDevices?.enumerateDevices) {
            micDevices = [{ value: "", label: "Default microphone" }]
            return
        }
        try {
            const list = await navigator.mediaDevices.enumerateDevices()
            const inputs = list.filter((d) => d.kind === "audioinput")
            micDevices = inputs.length ? inputs.map((d, i) => ({ value: d.deviceId, label: d.label || `Microphone ${i + 1}` })) : [{ value: "", label: "Default microphone" }]
            if (!selectedMicId && inputs[0]?.deviceId) {
                selectedMicId = inputs[0].deviceId
            }
        } catch {
            micDevices = [{ value: "", label: "Default microphone" }]
        }
    }

    function selectMicDevice(deviceId: string) {
        selectedMicId = deviceId
        ai.update((a) => ({ ...a, stt: { ...(a.stt || {}), micDeviceId: deviceId } }))
        if (micTesting) {
            stopMicTest()
            void startMicTest()
        }
    }

    function stopMicTest() {
        if (micTestTimer) {
            clearInterval(micTestTimer)
            micTestTimer = null
        }
        if (micLevelUnsub) {
            micLevelUnsub()
            micLevelUnsub = null
        }
        if (micTesting && $aiSttStatus.state !== "listening") {
            SpeechToText.disable()
        }
        micTesting = false
        micLevel = 0
    }

    async function startMicTest() {
        stopMicTest()
        micTesting = true
        micTestResult = ""
        micTestSecsLeft = Math.round(MIC_TEST_DURATION_MS / 1000)

        const samples: number[] = []
        let clipped = false
        micLevelUnsub = SpeechToText.onAudioLevel((lvl) => {
            micLevel = lvl
            samples.push(lvl)
            if (lvl >= 0.98) clipped = true
        })

        const started = await SpeechToText.restartCapture()
        // stopped, or replaced by a newer test, while the mic was opening
        if (!micTesting || ("aborted" in started && started.aborted)) return
        if (!started.ok) {
            stopMicTest()
            micTestResult = started.error || "Could not access microphone."
            return
        }

        void loadMicDevices()

        micTestTimer = setInterval(() => {
            micTestSecsLeft--
            if (micTestSecsLeft <= 0 || !micTesting) {
                stopMicTest()
                micTestResult = evaluateMicTest(samples, clipped).message
            }
        }, 1000)
    }

    // Step 4: Output display helpers
    async function loadDisplays() {
        try {
            const list = (await requestMain(Main.GET_DISPLAYS)) || []
            displays = [...list].sort((a: DisplayInfo, b: DisplayInfo) => Number(!!b.internal) - Number(!!a.internal) || a.bounds.x - b.bounds.x)
        } catch {
            displays = []
        } finally {
            displaysLoaded = true
        }
    }

    function selectDisplay(display: DisplayInfo) {
        if (!primaryOutputId) return
        const { x, y, width, height } = display.bounds
        outputs.update((a) => {
            if (!a[primaryOutputId]) return a
            a[primaryOutputId].bounds = { x, y, width, height }
            a[primaryOutputId].screen = display.id.toString()
            return a
        })
        setTimeout(() => {
            toggleOutputs([primaryOutputId], { state: true })
            const updated = $outputs[primaryOutputId]
            if (updated) send(OUTPUT, ["UPDATE_BOUNDS"], { id: primaryOutputId, ...updated })
        }, 100)
    }

    function identifyScreens() {
        send(OUTPUT, ["IDENTIFY_SCREENS"], displays)
    }

    // Step 5: AI keys
    async function refreshKeys() {
        const k = await refreshAiKeyStatus()
        if (k) keyStatus = k
    }
</script>

{#if !reopen && currentStep.id === "language"}
    <MaterialButton style="inset-inline-end: 0;" class="popup-options" icon="import" iconSize={1.3} title="setup.restore_data" on:click={restore} white />
{:else if reopen}
    <MaterialButton style="inset-inline-end: 0;" class="popup-options" icon="close" iconSize={1.3} title="actions.close" on:click={closeReopen} white />
{/if}

<div class="main" data-testid="setup-wizard" data-step={currentStep.id}>
    <nav class="steps" aria-label="Setup steps">
        {#each SETUP_WIZARD_STEPS as step, i (step.id)}
            <button type="button" class="step-pill" class:active={i === stepIndex} class:done={i < stepIndex} on:click={() => goToStep(i)}>
                <span class="num">{i + 1}</span>
                <span>{step.label}</span>
            </button>
        {/each}
    </nav>

    <h3 class="step-title">{currentStep.title}</h3>
    <HRule />

    <div class="step-body">
        {#if currentStep.id === "language"}
            <p class="hint">
                {reopen ? "Update language, clock format, or data folder." : ""}{#if !reopen}<T id="setup.good_luck" />{/if}
            </p>
            <p class="subhint"><T id="setup.change_later" />:</p>

            <InputRow>
                <MaterialDropdown style="width: 50%;" label={languageLabel} value={$language} options={getLanguageList()} on:change={(e) => setLanguage(e.detail)} flags />
                <MaterialToggleSwitch style="width: 50%;" label="settings.use24hClock" checked={$timeFormat === "24"} on:change={(e) => timeFormat.set(e.detail ? "24" : "12")} />
            </InputRow>

            <MaterialFolderPicker PICK_ID="DATA_SHOWS" label={translateText("settings.data_location", $dictionary)} value={$dataPath} on:change={updateDataPath} openButton={false} />
        {:else if currentStep.id === "bible"}
            {#if installedBibles.length}
                <MaterialDropdown label="Active Bible" value={$activeScripture?.id || installedBibles[0].id} options={bibleOptions} on:change={(e) => setActiveScripture(e.detail)} />
                <p class="subhint">{installedBibles.length} local {installedBibles.length === 1 ? "Bible" : "Bibles"} installed.</p>
            {:else}
                <p class="hint">No local Bibles installed yet. Download one below or skip and add later in Scripture settings.</p>
            {/if}

            <MaterialButton variant="outlined" icon={showCatalog ? "close" : "download"} on:click={() => (showCatalog = !showCatalog)}>
                {showCatalog ? "Hide Bible catalog" : "Download free Bibles"}
            </MaterialButton>

            {#if showCatalog}
                <div class="catalog-wrap">
                    <BibleCatalog />
                </div>
            {/if}
        {:else if currentStep.id === "mic"}
            <p class="hint">Pick the microphone or mixer line for live sermon detection, then run a quick level test.</p>

            <MaterialDropdown label="Microphone input" value={selectedMicId} options={micDevices} on:change={(e) => selectMicDevice(e.detail)} />

            <div class="meter-row">
                <div class="meter" role="meter" aria-label="Microphone level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(micLevel * 100)}>
                    <div class="meter-fill" class:hot={micLevel >= 0.9} style="width: {Math.min(100, Math.round(micLevel * 100))}%;" />
                </div>
                <span class="meter-pct">{Math.round(micLevel * 100)}%</span>
            </div>

            <div class="inline-actions">
                {#if micTesting}
                    <MaterialButton variant="contained" icon="stop" on:click={stopMicTest}>Stop test ({micTestSecsLeft}s)</MaterialButton>
                {:else}
                    <MaterialButton variant="outlined" icon="microphone" on:click={startMicTest}>Test microphone</MaterialButton>
                {/if}
            </div>

            {#if micTestResult}
                <p class="result" data-testid="mic-test-result">{micTestResult}</p>
            {/if}
        {:else if currentStep.id === "output"}
            <p class="hint">Select the screen your congregation sees. You can skip this on a single-screen laptop.</p>

            {#if externalDisplay}
                <MaterialButton variant="outlined" icon="display" on:click={() => externalDisplay && selectDisplay(externalDisplay)}>
                    Audience on external display ({externalDisplay.bounds.width}×{externalDisplay.bounds.height})
                </MaterialButton>
            {/if}

            {#if !displaysLoaded}
                <p class="subhint">Detecting displays...</p>
            {:else if displays.length}
                <div class="display-list">
                    {#each displays as display, i (display.id)}
                        {@const isExternal = !!externalDisplay && externalDisplay.id === display.id}
                        {@const isSelected = currentOutput?.screen === display.id.toString()}
                        <button type="button" class="display-card" class:selected={isSelected} on:click={() => selectDisplay(display)}>
                            <span>{formatDisplayLabel(display, i, isExternal)}</span>
                            {#if isSelected}<span class="badge">Selected</span>{/if}
                        </button>
                    {/each}
                </div>
            {:else}
                <p class="subhint">No displays reported. You can configure outputs later in Settings.</p>
            {/if}

            <div class="inline-actions">
                <MaterialButton variant="outlined" icon="search" on:click={identifyScreens} disabled={!displays.length}>Identify screens</MaterialButton>
                <MaterialButton variant="outlined" icon="refresh" on:click={loadDisplays}>Detect displays again</MaterialButton>
            </div>
        {:else if currentStep.id === "ai"}
            <p class="hint">Optional: connect free AI with your own OpenRouter key (or a paid Anthropic, Gemini or OpenAI key) for AI verse search and sermon tools. Skip to stay 100% offline/manual.</p>

            {#if !keyStatus.encryptionAvailable}
                <p class="warn" role="alert">OS keychain encryption is unavailable on this machine. Keys cannot be saved in plaintext.</p>
            {/if}

            <AiKeyCards status={keyStatus} on:connected={refreshKeys} />

            <p class="subhint">API keys are encrypted in your OS keychain, never shown again, and never logged.</p>
        {/if}
    </div>

    <div class="footer">
        <MaterialButton variant="outlined" disabled={stepIndex === 0} on:click={() => goToStep(prevStep(stepIndex))}>Back</MaterialButton>

        <div class="footer-right">
            {#if currentStep.skippable && !isLastStep}
                <MaterialButton variant="outlined" on:click={() => goToStep(nextStep(stepIndex))}>Skip</MaterialButton>
            {/if}

            {#if isLastStep}
                {#if !keyStatus.google && !keyStatus.anthropic}
                    <MaterialButton variant="outlined" on:click={finish}>Skip & finish</MaterialButton>
                {/if}
                <MaterialButton variant="contained" class="start" on:click={finish}>
                    <Icon id="check" size={1.2} />
                    {#if reopen}Done{:else}<T id="setup.get_started" />{/if}
                </MaterialButton>
            {:else}
                <MaterialButton variant="contained" on:click={() => goToStep(nextStep(stepIndex))}>Next</MaterialButton>
            {/if}
        </div>
    </div>
</div>

<style>
    .main {
        display: flex;
        flex-direction: column;
        gap: 10px;
        width: 100%;
        max-width: 680px;
        box-sizing: border-box;
    }

    .steps {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
    }

    .step-pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 5px 10px;
        border-radius: 999px;
        border: 1px solid var(--primary-lighter);
        background: var(--primary-darker);
        color: var(--text);
        font-size: 0.8em;
        opacity: 0.7;
        cursor: pointer;
    }

    .step-pill.done {
        opacity: 0.9;
    }

    .step-pill.active {
        opacity: 1;
        border-color: var(--secondary);
        font-weight: 600;
    }

    .step-pill .num {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 18px;
        height: 18px;
        border-radius: 50%;
        background: var(--primary-lighter);
        font-size: 0.85em;
    }

    .step-pill.active .num {
        background: var(--secondary);
        color: #fff;
    }

    .step-title {
        margin: 2px 0 0;
        font-size: 1.15em;
    }

    .step-body {
        display: flex;
        flex-direction: column;
        gap: 10px;
        min-height: 220px;
    }

    .hint {
        margin: 0;
        font-size: 0.92em;
        opacity: 0.9;
        white-space: normal;
    }

    .subhint {
        margin: 0;
        font-style: italic;
        font-size: 0.8em;
        opacity: 0.65;
        white-space: normal;
    }

    .catalog-wrap {
        max-height: 36vh;
        overflow: auto;
    }

    .meter-row {
        display: flex;
        align-items: center;
        gap: 10px;
    }

    .meter {
        flex: 1;
        height: 14px;
        border-radius: 7px;
        background: var(--primary-darkest);
        border: 1px solid var(--primary-lighter);
        overflow: hidden;
    }

    .meter-fill {
        height: 100%;
        background: #22c55e;
        transition: width 60ms linear;
    }

    .meter-fill.hot {
        background: #ef4444;
    }

    .meter-pct {
        min-width: 38px;
        text-align: right;
        font-size: 0.85em;
        opacity: 0.85;
    }

    .inline-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
    }

    .result {
        margin: 0;
        font-size: 0.9em;
        padding: 8px 10px;
        border-radius: 6px;
        background: var(--primary-darker);
        border: 1px solid var(--primary-lighter);
        white-space: normal;
    }

    .display-list {
        display: flex;
        flex-direction: column;
        gap: 6px;
    }

    .display-card {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 10px 12px;
        border-radius: 8px;
        border: 1px solid var(--primary-lighter);
        background: var(--primary-darker);
        color: var(--text);
        cursor: pointer;
        text-align: left;
    }

    .display-card.selected {
        border-color: var(--secondary);
    }

    .badge {
        font-size: 0.78em;
        font-weight: 600;
        color: var(--secondary);
    }

    .warn {
        margin: 0;
        padding: 8px 10px;
        border-radius: 6px;
        background: rgba(239, 68, 68, 0.16);
        color: #fca5a5;
        font-size: 0.85em;
        white-space: normal;
    }

    .footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        margin-top: 8px;
        padding-top: 10px;
        border-top: 1px solid var(--primary-lighter);
    }

    .footer-right {
        display: flex;
        align-items: center;
        gap: 8px;
    }
</style>
