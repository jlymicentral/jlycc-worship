<script lang="ts">
    // Live controls of the right column (were in the top toolbar). Previous/next and layer clears are Preview's own.
    import { activeShow, outLocked, outputCache, outputs, showsCache, special } from "../../stores"
    import { autoFireEnabled } from "../../utils/autoFire"
    import { ACTIONS } from "../../utils/keymap"
    import { keyTip } from "../../utils/keytips"
    import { goLiveAction } from "../../utils/goLive"
    import { getFirstActiveOutput, isOutCleared, setOutput } from "../helpers/output"
    import { OutputHelper } from "../helpers/OutputHelper"
    import { getLayoutRef } from "../helpers/show"
    import { startShow, updateOut } from "../helpers/showActions"
    import { clearBackground, clearOverlays, clearSlide, restoreOutput } from "./clear"
    import { previewSlide } from "./slidePreview"
    import { blackoutActive, failSafeActive, toggleBlackout, toggleFailSafe } from "./failSafe"
    import LiveShareButton from "./LiveShareButton.svelte"

    export let goLive = true // the Songs tab has its own, in the song header

    $: allCleared = isOutCleared(null, $outputs)
    $: slideCleared = isOutCleared("slide", $outputs)
    $: overlaysCleared = isOutCleared("overlays", $outputs, true)

    let logoActive = false

    function handleGoLive() {
        if ($outLocked) return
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

    function handleLogo() {
        if ($outLocked) return
        if (logoActive && $outputCache) {
            restoreOutput()
            logoActive = false
            return
        }
        if (!allCleared) {
            clearSlide()
            clearOverlays()
            clearBackground()
            logoActive = true
        } else if ($outputCache) {
            restoreOutput()
            logoActive = false
        } else {
            logoActive = !logoActive
        }
    }

    // the same setting as in Settings; only "off" is stored
    const toggleAutoFire = () => special.update((a) => ({ ...a, autoFire: !autoFireEnabled(a) }))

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
        <button type="button" class:active={logoActive} data-action="logo" data-title="Logo" disabled={$outLocked} on:click={handleLogo}>Logo</button>
        <button type="button" class:active={$failSafeActive} data-title="Fail-safe logo [F8]" on:click={toggleFailSafe}>Fail-safe</button>
        <button type="button" class="clear" class:active={slideCleared && overlaysCleared && !allCleared} data-title="Clear Slide [F2]" disabled={$outLocked || (slideCleared && overlaysCleared)} on:click={handleClear}>Clear</button>
        <button type="button" class:active={autoFireEnabled($special)} data-title="Auto Fire: a clicked song or verse goes live at once" aria-pressed={autoFireEnabled($special)} on:click={toggleAutoFire}>Auto Fire {autoFireEnabled($special) ? "on" : "off"}</button>
    </div>
    <LiveShareButton />
</div>

<style>
    .transport {
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding: 8px 10px;
        background: var(--primary);
        border-bottom: 1px solid var(--line);
    }
    .row {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(72px, 1fr)); /* two rows when narrow */
        gap: 6px;
    }
    button {
        height: 34px;
        white-space: nowrap;
        border: 1px solid var(--line);
        border-radius: var(--radius);
        background: var(--primary-lighter);
        color: var(--text);
        font: inherit;
        font-size: 13px;
        font-weight: bold;
        cursor: pointer;
    }
    button:hover:not(:disabled) {
        border-color: var(--line-strong);
    }
    button:disabled {
        opacity: 0.45;
        cursor: default;
    }
    button.active {
        border-color: var(--secondary);
        background: var(--secondary-opacity);
    }
    .golive {
        background: var(--live);
        border-color: var(--live);
        color: #06210f;
    }
    .clear:not(:disabled) {
        background: var(--danger-soft);
        border-color: var(--danger);
    }
</style>
