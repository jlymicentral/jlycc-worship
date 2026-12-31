<script lang="ts">
    import { actions, activePage, activePopup, activeShow, activeTimers, contextActive, groups, guideActive, isOptimizedMode, mainView, outLocked, outputs, overlayTimers, playingAudio, playingMetronome, quickSearchActive, resized, showsCache, slideTimers, special } from "../../../stores"
    import { DEFAULT_WIDTH, isDarkTheme } from "../../../utils/common"
    import { formatSearch } from "../../../utils/search"
    import { hotkeyOf } from "../../../utils/hotkey"
    import { isTypingTarget } from "../../../utils/shortcutsHelper"
    import { getNormalizedKey, previewCtrlShortcuts, previewShortcuts } from "../../../utils/shortcuts"
    import { isReservedControlShortcut, resolveSundayShortcut } from "../../../utils/sundayKeys"
    import { runAction } from "../../actions/actions"
    import AudioMeter from "../../drawer/audio/AudioMeter.svelte"
    import { getSlideText } from "../../edit/scripts/textStyle"
    import Icon from "../../helpers/Icon.svelte"
    import T from "../../helpers/T.svelte"
    import { getActiveOutputs, getFirstOutputIdWithBackground, isOutCleared, outputSlideHasContent, setOutput } from "../../helpers/output"
    import { getLayoutRef } from "../../helpers/show"
    import { getFewestOutputLines, getItemWithMostLines, playNextGroup, playPreviousGroup, updateOut } from "../../helpers/showActions"
    import { _show } from "../../helpers/shows"
    import { newSlideTimer } from "../../helpers/tick"
    import Button from "../../inputs/Button.svelte"
    import MaterialButton from "../../inputs/MaterialButton.svelte"
    import ShowActions from "../ShowActions.svelte"
    import Audio from "../tools/Audio.svelte"
    import MediaControls from "../tools/MediaControls.svelte"
    import NextTimer from "../tools/NextTimer.svelte"
    import Overlay from "../tools/Overlay.svelte"
    import Show from "../tools/Show.svelte"
    import TimerControls from "../tools/TimerControls.svelte"
    import ClearButtons from "./ClearButtons.svelte"
    import IcecastStatus from "./IcecastStatus.svelte"
    import MultiOutputs from "./MultiOutputs.svelte"
    import SpotifyController from "./SpotifyController.svelte"

    $: allActiveOutputs = getActiveOutputs($outputs, true, true, true)
    $: outputId = allActiveOutputs[0]
    let currentOutput: any = {}
    $: currentOutput = outputId ? $outputs[outputId] || {} : {}

    $: allOutputsWithBackground = allActiveOutputs.filter((id) => $outputs[id]?.out?.background)
    $: backgroundOutputId = getFirstOutputIdWithBackground(allOutputsWithBackground) || allOutputsWithBackground[0] || outputId
    $: currentBgOutput = backgroundOutputId ? $outputs[backgroundOutputId] || null : null

    let numberKeyTimeout: NodeJS.Timeout | null = null
    let previousNumberKey = ""
    function keydown(e: KeyboardEvent) {
        if (e.defaultPrevented) return
        if ($contextActive) return
        if ($guideActive || $activePopup === "assign_shortcut") return

        const ctrlShortcut = (e.ctrlKey || e.metaKey) && !e.altKey ? previewCtrlShortcuts[getNormalizedKey(e)] : null
        if (ctrlShortcut) {
            e.preventDefault()
            ctrlShortcut()
        }

        const functionKey = /^F(?:[1-9]|1[0-9]|2[0-4])$/
        const typing = e.target?.closest?.("input") || e.target?.closest?.(".edit") || isTypingTarget(e.target as Element) || $quickSearchActive
        if (typing && !functionKey.test(e.key)) return

        // letter and digit shortcuts all need Alt
        const hot = hotkeyOf(e)

        // Clear / Live / Blackout (even with a popup open) and Scripture verse-jump control keys always win over slide/group/action shortcuts
        if (
            hot &&
            (isReservedControlShortcut({ key: hot, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, shiftKey: e.shiftKey }) ||
                resolveSundayShortcut({
                    key: hot,
                    ctrlKey: e.ctrlKey,
                    metaKey: e.metaKey,
                    altKey: e.altKey,
                    shiftKey: e.shiftKey,
                    isTyping: Boolean(typing),
                    hasPopup: Boolean($activePopup),
                    mainView: $mainView,
                    activePage: $activePage
                }))
        )
            return

        // start action with custom shortcut key
        if (hot && !e.shiftKey && actionKeyActivate(hot.toUpperCase())) {
            e.preventDefault()
            return
        }

        // group shortcuts
        if (hot && (outSlide?.id || $activeShow) && !$outLocked) {
            // play slide with custom shortcut key
            let layoutRef = getLayoutRef(outSlide?.id || "active")
            let slideShortcutMatch = layoutRef.findIndex((ref) => ref.data?.actions?.slide_shortcut?.key?.toLowerCase() === hot)
            if (slideShortcutMatch > -1 && !e.shiftKey) {
                playSlideAtIndex(slideShortcutMatch)
                e.preventDefault()
                return
            }

            // play group with custom shortcut keys (with Shift: the previous one)
            if (checkGroupShortcuts(e, hot)) {
                e.preventDefault()
                return
            }

            const digit = /^[0-9]$/.test(hot)

            // play slide with number keys
            if ($special.numberKeys && digit) {
                e.preventDefault()
                previousNumberKey += hot

                if (numberKeyTimeout) clearTimeout(numberKeyTimeout)
                numberKeyTimeout = setTimeout(() => {
                    let slideIndex = Number(previousNumberKey) - 1
                    playSlideAtIndex(slideIndex)

                    numberKeyTimeout = null
                    previousNumberKey = ""
                }, 300)

                return
            }

            // play slide based on first text letter
            if ($special.autoLetterShortcut && !digit && !e.shiftKey) {
                const firstLetterMatch = layoutRef.findIndex((ref) => {
                    const slide = _show().get("slides")?.[ref.id]
                    const slideText = formatSearch(getSlideText(slide)).replace(/\d+/g, "").trim()
                    return slideText[0]?.toLowerCase() === hot
                })

                if (firstLetterMatch > -1) {
                    playSlideAtIndex(firstLetterMatch)
                    e.preventDefault()
                    return
                }
            }
        }

        if (previewShortcuts[e.key]) {
            if (previewShortcuts[e.key](e)) e.preventDefault()
            return
        }
    }

    function actionKeyActivate(key: string) {
        let actionTriggered = false

        Object.values($actions).forEach((action) => {
            // can become [object Object] in some rare cases
            if (typeof action.keypressActivate !== "string") return
            if (action.keypressActivate.toUpperCase() === key) {
                runAction(action, { source: "keypress" })
                actionTriggered = true
            }
        })

        return actionTriggered
    }

    function checkGroupShortcuts(e: any, hot: string) {
        let currentShowId = outSlide?.id || ($activeShow !== null ? ($activeShow.type === undefined || $activeShow.type === "show" ? $activeShow.id : null) : null)
        if (!currentShowId) return

        let showRef = getLayoutRef(currentShowId)
        let groupIds = showRef.map((a) => a.id)
        let showGroups = groupIds.length ? _show(currentShowId).slides(groupIds).get() : []
        if (!showGroups.length) return

        let globalGroupIds: string[] = []
        Object.entries($groups).forEach(([groupId, group]) => {
            if (typeof group.shortcut !== "string") return

            if (group.shortcut.toLowerCase() !== hot) return

            showGroups.forEach((slide) => {
                if (slide.globalGroup === groupId) globalGroupIds.push(slide.id)
            })
        })

        if (e.shiftKey) return playPreviousGroup(globalGroupIds, { showRef, outSlide, currentShowId })
        return playNextGroup(globalGroupIds, { showRef, outSlide, currentShowId })
    }

    function playSlideAtIndex(index: number) {
        let slideRef = getLayoutRef()
        if (index === -1) index = slideRef.length - 1
        if (!slideRef[index]) return

        updateOut("active", index, slideRef)
        setOutput("slide", { id: $activeShow?.id, layout: _show().get("settings.activeLayout"), index, line: 0 })
    }

    // active menu
    let activeClear: string | null = null
    let autoChange = true
    $: if (outputId) autoChange = true
    $: if (autoChange && ($outputs || $overlayTimers || $activeTimers || $playingMetronome)) {
        let active = getActiveClear(!isOutCleared("transition"), Object.keys($playingAudio).length || $playingMetronome, !isOutCleared("overlays") || !isOutCleared("effects"), !isOutCleared("slide") && (outputSlideHasContent(currentOutput) || isOutCleared("background")), !isOutCleared("background"))
        if (active !== activeClear) activeClear = active
    }
    // enable autochange again if active has no value
    $: if (!autoChange && ($outputs || $playingAudio || $playingMetronome || $overlayTimers || $activeTimers)) checkStillActive()
    function checkStillActive() {
        if (activeClear === "nextTimer" && isOutCleared("transition")) autoChange = true
        else if (activeClear === "audio" && !Object.keys($playingAudio).length && !$playingMetronome) autoChange = true
        else if (activeClear === "overlays" && isOutCleared("overlays") && isOutCleared("effects")) autoChange = true
        else if (activeClear === "slide" && !(!isOutCleared("slide") && (outputSlideHasContent(currentOutput) || isOutCleared("background")))) autoChange = true
        else if (activeClear === "background" && isOutCleared("background")) autoChange = true
    }

    // don't update instantly in case it changes back quickly like slide timers
    let updatedActiveClear: string | null = null
    let updateActiveClearTimeout: NodeJS.Timeout | null = null
    $: if (activeClear !== undefined) updateActiveClear()
    function updateActiveClear() {
        if (updateActiveClearTimeout) clearTimeout(updateActiveClearTimeout)
        updateActiveClearTimeout = setTimeout(() => {
            updatedActiveClear = activeClear
        })
    }

    function getActiveClear(slideTimer: any, audio: any, overlays: any, slide: any, background: any) {
        if (slideTimer) return "nextTimer"
        if (audio) return "audio"
        if (overlays) return "overlays"
        if (slide) return "slide"
        if (background) return "background"
        return null
    }

    // slide timer
    let timer: any = {}
    $: timer = outputId && $slideTimers[outputId] ? $slideTimers[outputId] : {}
    $: Object.entries($outputs).forEach(([id, output]) => {
        if ((Object.keys($outputs)?.length > 1 && !output.enabled) || output.stageOutput) return
        if (!output.out?.transition || $slideTimers[id]?.timer) return

        const data = output.out.transition
        newSlideTimer(id, data.duration, data.folderPath || "")
    })

    // $: currentStyle = $styles[currentOutput?.style] || {}

    // LINES

    $: outSlide = currentOutput.out?.slide
    $: ref = outSlide ? (outSlide?.id === "temp" ? [{ temp: true, items: outSlide.tempItems, id: "" }] : _show(outSlide.id).layouts([outSlide.layout]).ref()[0] || []) : []
    let linesIndex: null | number = null
    let maxLines: null | number = null
    $: amountOfLinesToShow = getFewestOutputLines($outputs)
    $: showSlide = outSlide?.index !== undefined && ref ? _show(outSlide.id).slides([ref[outSlide.index]?.id]).get()?.[0] : null
    $: slideLines = showSlide ? getItemWithMostLines(showSlide) : null
    $: maxLines = slideLines && amountOfLinesToShow && amountOfLinesToShow < slideLines ? Math.ceil(slideLines / amountOfLinesToShow) : null
    $: outputLine = amountOfLinesToShow && outSlide ? outSlide.line || 0 : null
    $: linesPercentage = slideLines && outputLine !== null ? outputLine / slideLines : 0
    $: linesIndex = maxLines !== null ? Math.floor(maxLines * linesPercentage) : 0

    // HIDE PREVIEW

    let enablePreview = true

    // hide preview in draw page
    // $: enablePreview = ["show", "edit", "settings"].includes($activePage)
    // $: if ($activePage === "draw") enablePreview = false

    const light = !isDarkTheme()
    $: isOptimized = $isOptimizedMode
    $: isSplitted = $resized.rightPanel > DEFAULT_WIDTH * 1.8

    // EW8 Live panel header + clickable live slide thumbnails (reusing outSlide & ref)
    $: liveShowData = outSlide?.id && outSlide.id !== "temp" ? $showsCache[outSlide.id] : null
    $: liveHeaderTitle = liveShowData?.name ? `Live - ${liveShowData.name}` : "Live"
    $: liveSlides = ref.map((r: any, idx: number) => {
        const slideObj = r?.temp ? { items: r.items } : liveShowData?.slides?.[r?.id]
        const text = (slideObj?.items || []).flatMap((item: any) => (item.lines || []).map((line: any) => (line.text || []).map((t: any) => t.value).join(""))).join("\n")
        const label = slideObj?.group || `Slide ${idx + 1}`
        return { index: idx, label, text }
    })

    function jumpLiveSlide(index: number) {
        if (!outSlide?.id || $outLocked) return
        if (outSlide.id === "temp") {
            setOutput("slide", { ...outSlide, index, line: 0 })
            return
        }
        updateOut("active", index, ref)
        setOutput("slide", { id: outSlide.id, layout: outSlide.layout || liveShowData?.settings?.activeLayout, index, line: 0 })
    }

    let liveListOpen = false
</script>

<svelte:window on:keydown={keydown} />

<div id="previewArea" class="main" class:ew-live={$activePage === "show"}>
    {#if $activePage === "show"}
        <div class="ew-col-header">
            <span class="ew-col-title">{liveHeaderTitle}</span>
        </div>
        <button type="button" class="ew-live-toggle" aria-expanded={liveListOpen} on:click={() => (liveListOpen = !liveListOpen)}>
            {liveListOpen ? "▾" : "▸"} Live slides ({liveSlides.length})
        </button>
        {#if liveListOpen}
            <div class="ew-live-slides">
                {#if liveSlides.length > 0}
                    <div class="ew-live-grid">
                        {#each liveSlides as s (s.index)}
                            <button type="button" class="ew-live-tile" class:active={outSlide?.index === s.index} disabled={$outLocked} title={`${s.index + 1}. ${s.label}`} on:click={() => jumpLiveSlide(s.index)}>
                                <span class="ew-tile-num">{s.index + 1}</span>
                                <span class="ew-tile-text">{s.text || "(Empty)"}</span>
                                <span class="ew-tile-lbl">{s.label}</span>
                            </button>
                        {/each}
                    </div>
                {:else}
                    <div class="ew-live-empty">Double-click a schedule item or press Go Live</div>
                {/if}
            </div>
        {/if}
        <div class="ew-sub-header">Live Output</div>
    {/if}
    {#if enablePreview}
        <div class="top">
            <MaterialButton class="hide" icon="hide" style="z-index: 2;" title="preview._hide_preview" on:click={() => (enablePreview = false)} />
            <!-- disable before hiding: disableTransitions={!enablePreview} -->
            <MultiOutputs />
            <div class="preview-meter">
                <AudioMeter channelId="main" preview />
            </div>
        </div>
    {:else}
        <Button on:click={() => (enablePreview = true)} style="width: 100%;" center dark>
            <Icon id="eye" right />
            <T id="preview.show_preview" />
        </Button>
    {/if}

    {#if enablePreview}
        <div class="section" style="margin-bottom: 2px;" class:float={!isSplitted && $activePage !== "show" && $activePage !== "settings"} class:light class:isOptimized>
            <ShowActions {currentOutput} {ref} {linesIndex} {maxLines} />
        </div>
    {/if}

    {#if $activePage === "show"}
        <div class="section clear-btns" style="margin-top: 2px;">
            <ClearButtons bind:autoChange activeClear={updatedActiveClear} on:update={(e) => (activeClear = e.detail)} />

            {#if updatedActiveClear === "background"}
                <MediaControls currentOutput={currentBgOutput} outputId={backgroundOutputId} />
            {:else if updatedActiveClear === "slide"}
                <Show {currentOutput} {ref} {linesIndex} {maxLines} />
            {:else if updatedActiveClear === "overlays"}
                <Overlay {currentOutput} />
            {:else if updatedActiveClear === "audio"}
                <Audio />
            {:else if updatedActiveClear === "nextTimer"}
                {#if Object.keys($overlayTimers).length}
                    <!-- WIP display overlay timer time -->
                {:else if timer?.timer}
                    <NextTimer {currentOutput} timer={timer?.timer ? timer : { time: 0, paused: true, timer: {} }} />
                {:else if $activeTimers}
                    <TimerControls />
                {/if}
            {/if}
        </div>

        <IcecastStatus />
        <SpotifyController />
    {/if}
</div>

<style>
    /* A wide panel must not make the monitor so tall that the controls under it are cut off: the
       controls keep their height and the monitor gets what is left (590px = everything else in the
       window, including the Share button and the Windows menu bar). */
    #previewArea.ew-live > .section {
        flex-shrink: 0;
    }
    #previewArea.ew-live .top {
        width: 100%;
        max-width: max(200px, calc((100vh - 590px) * 16 / 9));
        margin-inline: auto;
    }

    .ew-live-toggle {
        order: 10;
        flex-shrink: 0;
        padding: 5px 10px;
        border: none;
        border-top: 1px solid var(--line);
        background: var(--primary-darker);
        color: var(--text-muted);
        font: inherit;
        font-size: 12px;
        text-align: start;
        cursor: pointer;
    }

    /* 0.8: the live screen and its controls come first, the list of its slides last */
    #previewArea.ew-live .ew-live-slides {
        order: 11;
        min-height: 0; /* the list gives up its space before the controls do */
    }

    .main {
        /* max-height: 50%; */
        flex: 1;
        min-width: 50%;
        position: relative;
    }
    .main.ew-live {
        display: flex;
        flex-direction: column;
        overflow-y: auto;
        background-color: var(--primary);
    }
    .ew-col-header {
        height: 28px;
        min-height: 28px;
        padding: 0 10px;
        display: flex;
        align-items: center;
        background-color: var(--primary-lighter);
        border-bottom: 1px solid var(--primary-darkest);
        color: #d4d4d4;
        font-size: 12px;
        font-weight: 600;
        flex-shrink: 0;
    }
    .ew-col-title {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .ew-sub-header {
        height: 22px;
        min-height: 22px;
        padding: 0 10px;
        display: flex;
        align-items: center;
        background-color: var(--primary-lighter);
        border-top: 2px solid var(--primary-darkest);
        border-bottom: 1px solid var(--primary-darkest);
        color: #bdbdbd;
        font-size: 11px;
        font-weight: 600;
        flex-shrink: 0;
    }
    .ew-live-slides {
        flex: 1;
        min-height: 96px;
        max-height: 260px;
        overflow-y: auto;
        padding: 8px;
        background-color: var(--primary-darker);
    }
    .ew-live-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(112px, 1fr));
        gap: 6px;
    }
    .ew-live-tile {
        position: relative;
        aspect-ratio: 16 / 10;
        border: 1px solid var(--line);
        border-radius: 3px;
        background-color: #0b0b0b;
        color: #f1f5f9;
        padding: 6px 6px 18px;
        display: flex;
        align-items: center;
        justify-content: center;
        text-align: center;
        overflow: hidden;
        cursor: pointer;
    }
    .ew-live-tile:hover:not(:disabled) {
        border-color: var(--secondary);
    }
    .ew-live-tile.active {
        border: 2px solid var(--secondary);
        box-shadow: 0 0 0 1px var(--secondary);
    }
    .ew-tile-num {
        position: absolute;
        top: 2px;
        left: 4px;
        font-size: 10px;
        color: #9ca3af;
        font-weight: 700;
    }
    .ew-tile-text {
        white-space: pre-line;
        font-size: 10px;
        line-height: 1.25;
        display: -webkit-box;
        -webkit-line-clamp: 3;
        -webkit-box-orient: vertical;
        overflow: hidden;
        word-break: break-word;
    }
    .ew-tile-lbl {
        position: absolute;
        inset-inline: 0;
        bottom: 0;
        height: 16px;
        line-height: 16px;
        padding: 0 4px;
        font-size: 9px;
        font-weight: 600;
        color: #d4d4d4;
        background-color: var(--primary-lighter);
        text-align: left;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .ew-live-tile.active .ew-tile-lbl {
        background-color: var(--secondary);
        color: var(--textInvert);
    }
    .ew-live-empty {
        height: 100%;
        min-height: 76px;
        display: flex;
        align-items: center;
        justify-content: center;
        text-align: center;
        font-size: 11px;
        color: #888888;
        padding: 8px;
    }

    .top {
        display: flex;
        position: relative;
    }
    /* button {
    background-color: inherit;
    color: inherit;
    border: none;
  } */

    .top :global(.hide:not(.contained):not(.isActive):not(:disabled)) {
        position: absolute;
        top: 10px;
        inset-inline-end: 16px;
        z-index: 1;
        background-color: rgb(0 0 0 / 0.3) !important;
        border: 1px solid rgb(255 255 255 / 0.15) !important;
        width: 40px;
        height: 40px;
        opacity: 0;
        transition:
            opacity 0.2s,
            background-color 0.2s;
    }
    .top :global(.hide:not(.contained):not(.isActive):not(:disabled):hover) {
        background-color: rgb(0 0 0 / 0.7) !important;
    }
    .top:hover > :global(.hide:not(.contained):not(.isActive):not(:disabled)) {
        opacity: 1;
    }

    .section {
        display: flex;
        flex-direction: column;

        position: relative;

        background-color: var(--primary-darker);
        border: 1px solid var(--primary-lighter);
        margin: 5px;
        border-radius: 10px;

        overflow: hidden;

        transition: transform 0.2s ease;
    }

    .section.clear-btns {
        position: sticky;
        bottom: 5px;
        z-index: 10;
    }

    .section.float {
        position: absolute;
        width: calc(100% - 10px);
        transform: translateY(calc(-100% - 9px));

        --background: rgba(25, 25, 35, 0.6);
        background-color: var(--background);
        backdrop-filter: blur(3px);
    }
    .section.float.light {
        --background: rgba(225, 225, 225, 0.6);
    }

    .preview-meter {
        position: absolute;
        top: 0;
        bottom: 0;
        right: 0;
        width: 4px;
        z-index: 5;
    }
</style>
