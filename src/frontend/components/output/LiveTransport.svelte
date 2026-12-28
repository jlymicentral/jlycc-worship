<script lang="ts">
    // Live controls of the right column (were in the top toolbar). Previous/next and layer clears are Preview's own.
    import { activeShow, outLocked, outputs, showsCache } from "../../stores"
    import { ACTIONS } from "../../utils/keymap"
    import { keyTip } from "../../utils/keytips"
    import { goLiveAction } from "../../utils/goLive"
    import { getFirstActiveOutput, isOutCleared, setOutput } from "../helpers/output"
    import { OutputHelper } from "../helpers/OutputHelper"
    import { getLayoutRef } from "../helpers/show"
    import { startShow, updateOut } from "../helpers/showActions"
    import { clearOverlays, clearSlide } from "./clear"
    import { previewSlide } from "./slidePreview"
    import { blackoutActive, failSafeActive, toggleBlackout, toggleFailSafe, logoActive, toggleLogo } from "./failSafe"
    import LiveShareButton from "./LiveShareButton.svelte"

    export let goLive = true // the Songs tab has its own, in the song header

    $: allCleared = isOutCleared(null, $outputs)
    $: slideCleared = isOutCleared("slide", $outputs)
    $: overlaysCleared = isOutCleared("overlays", $outputs, true)

    function handleGoLive() {
        if ($outLocked) return
        logoActive.set(false) // going live takes the logo off
        const action = goLiveAction($activeShow, getFirstActiveOutput($outputs)?.out?.slide?.id || "", allCleared, $previewSlide)
        if (action === "slide") {
            sendSlide($activeShow!.id, $previewSlide!)
            return
        }
        if (action === "start") {
            startShow($activeShow!.id)
            return
        }
        OutputHelper.advanceOutputs("next")
    }

    function sendSlide(id: string, index: number) {
        const ref = getLayoutRef(id)
        if (!ref[index]) return
        updateOut("active", index, ref)
        setOutput("slide", { id, layout: $showsCache[id]?.settings?.activeLayout, index, line: 0 })
    }

    function handleClear() {
        if ($outLocked) return
        clearSlide()
        if (!overlaysCleared) clearOverlays()
    }
</script>

<div class="transport">
    {#if goLive}
        <button type="button" class="golive" data-title={keyTip("Go Live / Next Slide", ACTIONS.goLive.def)} disabled={$outLocked} on:click={handleGoLive}>&#9654; Go Live{$previewSlide === null ? "" : ` · slide ${$previewSlide + 1}`}</button>
    {/if}
    <div class="row">
        <button type="button" class:active={$blackoutActive} data-title="Black screens, press again to restore [F6]" aria-pressed={$blackoutActive} on:click={toggleBlackout}>Black</button>
        <button type="button" class:active={$logoActive} data-action="logo" data-title="Logo" disabled={$outLocked} on:click={toggleLogo}>Logo</button>
        <button type="button" class:active={$failSafeActive} data-title="Fail-safe logo [F8]" on:click={toggleFailSafe}>Fail-safe</button>
        <button type="button" class="clear" class:active={slideCleared && overlaysCleared && !allCleared} data-title="Clear slide and overlays" disabled={$outLocked || (slideCleared && overlaysCleared)} on:click={handleClear}>Clear</button>
    </div>
    <LiveShareButton />
</div>

<style>
    .transport {
        display: flex;
        flex-direction: column;
        gap: 7px;
        padding: 10px 12px;
        background: var(--bg-panel, #121620);
        border-bottom: 1px solid var(--line, rgba(255, 255, 255, 0.075));
    }
    .row {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(72px, 1fr)); /* two rows when narrow */
        gap: 6px;
    }
    button {
        height: 36px;
        white-space: nowrap;
        border: 1px solid var(--line-strong, rgba(255, 255, 255, 0.14));
        border-radius: var(--radius, 8px);
        background: var(--bg-elevated, #181d2a);
        color: var(--text, #f1f5f9);
        font: inherit;
        font-size: 12.5px;
        font-weight: 600;
        letter-spacing: -0.01em;
        cursor: pointer;
    }
    button:hover:not(:disabled) {
        background: var(--bg-hover, #202738);
        border-color: rgba(255, 255, 255, 0.22);
    }
    button:disabled {
        opacity: 0.45;
        cursor: default;
    }
    button.active {
        border-color: var(--secondary, #2dd4bf);
        background: var(--secondary-opacity, rgba(45, 212, 191, 0.14));
        color: var(--secondary, #2dd4bf);
    }
    .golive {
        background: linear-gradient(180deg, #14c98d 0%, #10b981 100%);
        border-color: #10b981;
        color: #042f2e;
        box-shadow: 0 2px 12px rgba(16, 185, 129, 0.26);
        font-weight: 700;
    }
    .golive:hover:not(:disabled) {
        background: linear-gradient(180deg, #22d397 0%, #10b981 100%);
        border-color: #34d399;
    }
    .clear:not(:disabled) {
        background: var(--danger-soft, rgba(244, 63, 94, 0.14));
        border-color: rgba(244, 63, 94, 0.45);
        color: #fda4af;
    }
</style>
