<script lang="ts">
    import { onMount } from "svelte"
    import { get } from "svelte/store"
    import { Main } from "../../../../types/IPC/Main"
    import { requestMain } from "../../../IPC/main"
    import { activePage, activePopup, ai, settingsTab } from "../../../stores"
    import { newToast } from "../../../utils/common"
    import { outputLive } from "../../../utils/updateStatus"
    import { SpeechToText } from "../../stt/stt"
    import { openAiConnectSafely, refreshAiKeyStatus } from "../../llm/llmManager"
    import { activeFailure, clearFailure, createPaidHelpController, PAID_CONSENT_MESSAGE } from "../../failureStore"

    let hasPaidKey = false
    let fixing = false
    let fixStatus = ""
    let askConsent = false
    let runningPaid = false
    let paidAdvice = ""
    let canUndo = false

    $: failure = $activeFailure
    // M4: Instantiate controller once so undoSnapshot & consent survive reactive updates
    let controller = createPaidHelpController({ hasPaidKey: Boolean($ai.paidKeyEnabled), isOutputLive: get(outputLive) })

    onMount(async () => {
        const res = await refreshAiKeyStatus()
        hasPaidKey = Boolean(res?.hasPaidKey || $ai.paidKeyEnabled)
        controller = createPaidHelpController({ hasPaidKey, isOutputLive: get(outputLive) })
    })

    async function runFreeFix() {
        if (!failure || fixing) return
        fixing = true
        fixStatus = "Trying free fix..."
        try {
            if (failure.kind === "mic") {
                const res = await SpeechToText.enable()
                fixStatus = res.ok ? "Microphone restarted." : "Still unable to start microphone. Check Settings > AI."
                if (res.ok) {
                    newToast("Microphone restarted")
                    clearFailure()
                    activePopup.set(null)
                }
            } else if (failure.kind === "ai_key") {
                openAiConnectSafely()
            } else if (failure.kind === "output_screen") {
                settingsTab.set("display_settings")
                activePage.set("settings")
                activePopup.set(null)
            } else if (failure.kind === "web_remote") {
                await requestMain(Main.WEB_REMOTE, { id: "remote", on: false })
                fixStatus = "Web remote reset. Turn it back on when ready."
            }
        } finally {
            fixing = false
        }
    }

    function clickPremiumHelp() {
        const check = controller.requestPremiumHelp()
        if (check.needsConsent) askConsent = true
    }

    async function confirmPaidHelp() {
        if (!failure || runningPaid) return
        if (!controller.grantConsent() || !controller.canRunPaidModel()) return
        askConsent = false
        runningPaid = true
        paidAdvice = "Asking your paid AI model..."
        try {
            const res = await requestMain(Main.AI_LLM_COMPLETE, {
                paid: true,
                options: {
                    systemPrompt: "You help fix My Worship setup/settings errors (mic, AI key, output screen, web remote). Suggest safe setup steps only. Never suggest deleting user data. Keep answer under 60 words in plain English.",
                    prompt: `Failure type: ${failure.kind}. Title: ${failure.title}. Detail: ${failure.detail}`
                }
            })
            paidAdvice = res?.text || res?.error || "Could not get paid AI help."
        } finally {
            runningPaid = false
        }
    }

    function applySafeResetSetting() {
        if (!failure) return
        const res = controller.applySuggestedFix({ ...$ai }, { showOrb: true }, true)
        if (!res.applied || !res.nextSettings) {
            newToast(res.reason || "Could not apply setup change")
            return
        }
        ai.set(res.nextSettings as any)
        canUndo = true
        newToast("Enabled AI button so you can inspect the microphone")
    }

    function undoFix() {
        const restored = controller.undo()
        if (!restored) return
        ai.set(restored as any)
        canUndo = false
        newToast("Reverted setup change")
    }

    function close() {
        clearFailure()
        activePopup.set(null)
    }
</script>

<div class="failed-box" data-testid="something-failed-popup">
    <h3>Something failed</h3>
    {#if failure}
        <p class="title"><strong>{failure.title}</strong></p>
        <p class="detail">{failure.detail}</p>
    {:else}
        <p class="detail">An error occurred.</p>
    {/if}

    {#if $outputLive}
        <p class="live-note">Output is currently live. Nothing will change unless you click a button below.</p>
    {/if}

    <div class="actions">
        <button type="button" class="btn primary" disabled={fixing} on:click={runFreeFix}>{fixing ? "Fixing..." : "Fix"}</button>

        {#if hasPaidKey || $ai.paidKeyEnabled}
            <button type="button" class="btn secondary" disabled={runningPaid} on:click={clickPremiumHelp}>Premium AI help</button>
        {/if}

        {#if canUndo}
            <button type="button" class="btn secondary" on:click={undoFix}>Undo</button>
        {/if}

        <button type="button" class="btn secondary" on:click={close}>Dismiss</button>
    </div>

    {#if askConsent}
        <div class="consent" role="alertdialog" aria-label="Paid AI consent">
            <p>{PAID_CONSENT_MESSAGE}</p>
            <div class="actions">
                <button type="button" class="btn secondary" on:click={() => { controller.revokeConsent(); askConsent = false }}>Cancel</button>
                <button type="button" class="btn primary" on:click={confirmPaidHelp}>Yes, use paid model</button>
            </div>
        </div>
    {/if}

    {#if fixStatus}<p class="status">{fixStatus}</p>{/if}

    {#if paidAdvice}
        <div class="advice">
            <p>{paidAdvice}</p>
            {#if failure?.kind === "mic"}
                <button type="button" class="btn secondary" on:click={applySafeResetSetting}>Show AI mic panel</button>
            {/if}
        </div>
    {/if}
</div>

<style>
    .failed-box { width: 460px; max-width: 90vw; display: flex; flex-direction: column; gap: 10px; font-size: 13px; }
    h3 { margin: 0; font-size: 16px; color: #fca5a5; }
    p { margin: 0; line-height: 1.4; white-space: normal; overflow: visible; text-overflow: clip; }
    .detail { opacity: 0.85; }
    .live-note { font-size: 12px; padding: 6px 10px; border-radius: 6px; background: rgba(34, 197, 94, 0.14); color: #bbf7d0; }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; }
    .btn {
        height: 32px;
        padding: 0 12px;
        border-radius: 6px;
        border: 1px solid var(--line, #2a2e37);
        background: var(--primary-lighter, #1e222a);
        color: var(--text, #eef0f4);
        font-size: 12.5px;
        font-weight: 600;
        cursor: pointer;
    }
    .btn.primary { background: var(--secondary, #e04a32); border-color: var(--secondary, #e04a32); color: #fff; }
    .consent, .advice {
        border: 1px solid var(--line, #2a2e37);
        border-radius: 8px;
        padding: 10px;
        background: var(--primary-darker, #14161b);
        display: flex;
        flex-direction: column;
        gap: 8px;
    }
    .status { font-size: 12px; opacity: 0.85; }
</style>
