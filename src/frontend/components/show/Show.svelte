<script lang="ts">
    import { activeEdit, activePage, activeProject, activeShow, autoOpenedTimeline, outLocked, projects, resized, showsCache, special, templateApplied } from "../../stores"
    import { DEFAULT_WIDTH } from "../../utils/common"
    import Capture from "../drawer/live/Capture.svelte"
    import NdiStream from "../drawer/live/NDIStream.svelte"
    import { createGlobalTimerFromLocalTimer } from "../drawer/timers/timers"
    import { getLayoutRef } from "../helpers/show"
    import { updateOut } from "../helpers/showActions"
    import Icon from "../helpers/Icon.svelte"
    import { setOutput } from "../helpers/output"
    import HoverButton from "../inputs/HoverButton.svelte"
    import Splash from "../main/Splash.svelte"
    import Camera from "../output/Camera.svelte"
    import Layouts from "../slide/Layouts.svelte"
    import Resizeable from "../system/Resizeable.svelte"
    import Timeline from "../timeline/Timeline.svelte"
    import AudioPreview from "./AudioPreview.svelte"
    import EffectPreview from "./effect/EffectPreview.svelte"
    import FolderShow from "./folder/FolderShow.svelte"
    import MediaPreview from "./media/MediaPreview.svelte"
    import OverlayPreview from "./overlay/OverlayPreview.svelte"
    import PdfPreview from "./pdf/PdfPreview.svelte"
    import ProjectShowPlaceholder from "./placeholder/ProjectShowPlaceholder.svelte"
    import PowerPointPreview from "./ppt/PowerPointPreview.svelte"
    import Section from "./Section.svelte"
    import ShowNotes from "./ShowNotes.svelte"
    import Slides from "./Slides.svelte"

    $: show = $activeShow

    // check for timer & create global
    $: if (show?.id) createGlobalTimerFromLocalTimer(show?.id)

    $: position = $projects[$activeProject || ""]?.shows?.findIndex((a) => a.id === show?.id)

    // TIMELINE

    $: currentShow = show && (show.type || "show") === "show" ? $showsCache[show.id] : null
    $: layoutId = currentShow?.settings?.activeLayout || null
    $: hasTimelineContent = ((layoutId && currentShow?.layouts?.[layoutId]?.timeline?.actions?.length) || 0) > 0

    $: if ($autoOpenedTimeline && ($resized.timeline || 0) > 40) autoOpenedTimeline.set(false)

    let previousShow = ""
    let previousHasContent = false
    $: {
        const currentShow = show ? `${show.id}_${layoutId}` : ""
        const showChanged = currentShow !== previousShow
        previousShow = currentShow

        if (hasTimelineContent) {
            if ((showChanged || !previousHasContent) && !$special.timelineActive) autoOpenTimeline()
        } else if ($autoOpenedTimeline && $special.timelineActive) {
            autoOpenTimeline(false)
        }
        previousHasContent = hasTimelineContent
    }

    function autoOpenTimeline(open = true) {
        special.update((a) => ({ ...a, timelineActive: open }))
        autoOpenedTimeline.set(open)
        resized.update((a) => ({ ...a, timeline: open ? 40 : DEFAULT_WIDTH }))
    }
    // EW8 Preview Output state (reactive directly to currentShow & activeShow)
    $: isShowItem = !!show && (show.type || "show") === "show"
    $: activeLayoutSlides = isShowItem && layoutId && currentShow?.layouts?.[layoutId]?.slides ? currentShow.layouts[layoutId].slides : []
    $: previewRef = isShowItem && show?.id && currentShow ? getLayoutRef(show.id) : activeLayoutSlides
    let previewIndex = 0
    let lastPreviewShowId = ""
    $: if (show?.id !== lastPreviewShowId) {
        lastPreviewShowId = show?.id || ""
        previewIndex = 0
    }
    $: previewCount = activeLayoutSlides.length || previewRef.length
    $: clampedPreviewIndex = previewCount > 0 ? Math.min(previewIndex, previewCount - 1) : 0
    $: activeSlideId = activeLayoutSlides[clampedPreviewIndex]?.id || previewRef[clampedPreviewIndex]?.id || ""
    $: previewSlideData = isShowItem && activeSlideId ? currentShow?.slides?.[activeSlideId] : null
    $: previewSlideText = previewSlideData ? (previewSlideData.items || []).flatMap((item) => (item.lines || []).map((line) => (line.text || []).map((t) => t.value).join(""))).join("\n") : ""
    $: previewHeaderTitle = show ? `Preview - ${currentShow?.name || show.name || "Item"}` : "Preview"

    function previewPrev() {
        if (clampedPreviewIndex > 0) previewIndex = clampedPreviewIndex - 1
    }
    function previewNext() {
        if (clampedPreviewIndex < previewCount - 1) previewIndex = clampedPreviewIndex + 1
    }
    function previewGoLive() {
        if (!isShowItem || !show?.id || $outLocked || !previewRef[clampedPreviewIndex]) return
        updateOut("active", clampedPreviewIndex, previewRef)
        setOutput("slide", { id: show.id, layout: currentShow?.settings?.activeLayout, index: clampedPreviewIndex, line: 0 })
    }
    function openPreviewEditor() {
        if (!isShowItem || !show?.id) return
        activeEdit.set({ type: "show", slide: clampedPreviewIndex, items: [], showId: show.id })
        activePage.set("edit")
    }
</script>

<div class="double">
    <div class="ew-col-header">
        <span class="ew-col-title">{previewHeaderTitle}</span>
        {#if isShowItem && show?.id}
            <button type="button" class="ew-header-edit" title="Edit song in Song Editor" on:click={openPreviewEditor}>Edit</button>
        {/if}
    </div>
    <div id="showArea" class="main" class:highlight={$templateApplied}>
        {#if show}
            {#if show.type === "video" || show.type === "image" || show.type === "player"}
                <MediaPreview />
            {:else if show.type === "audio"}
                <AudioPreview active={$activeShow} />
            {:else if show.type === "section"}
                {#key position !== undefined}
                    <!-- update content when moving position in project -->
                    <Section section={show} />
                {/key}
            {:else if show.type === "overlay"}
                <OverlayPreview {show} />
            {:else if show.type === "effect"}
                <EffectPreview {show} />
            {:else if show.type === "pdf"}
                {#key show}
                    <PdfPreview {show} index={show.index || 0} />
                {/key}
            {:else if show.type === "ppt"}
                <!-- DEPRECATED -->
                <PowerPointPreview {show} />
            {:else if show.type === "camera"}
                <HoverButton
                    icon="play"
                    size={10}
                    on:click={() => {
                        if (!$outLocked) setOutput("background", { id: show.id, type: show.type })
                    }}
                >
                    <Camera id={show.id} groupId={show.data?.groupId} class="media" preview />
                </HoverButton>
            {:else if show.type === "screen"}
                <HoverButton
                    icon="play"
                    size={10}
                    on:click={() => {
                        if (!$outLocked) setOutput("background", { id: show.id, type: show.type })
                    }}
                >
                    <Capture screen={{ id: show.id, name: show.name || "" }} streams={[]} background />
                </HoverButton>
            {:else if show.type === "ndi"}
                <HoverButton
                    icon="play"
                    size={10}
                    on:click={() => {
                        if (!$outLocked) setOutput("background", { id: show.id, type: show.type })
                    }}
                >
                    <NdiStream screen={{ id: show.id, name: show.name || "" }} background />
                </HoverButton>
            {:else if show.type === "folder"}
                {#key show.id}
                    <FolderShow path={show.id} index={show.index || 0} />
                {/key}
            {:else if (show.type || "show") === "show"}
                <Slides showId={$activeShow?.id || ""} />
                <Layouts />
            {:else if show.type === "show_placeholder"}
                <ProjectShowPlaceholder />
            {:else}
                <p style="text-align: center;text-transform: capitalize;opacity: 0.8;">{show.type}</p>
            {/if}
        {:else}
            <Splash />
        {/if}
    </div>

    {#if show && (show.type || "show") === "show"}
        <div class="ew-preview-output">
            <div class="ew-sub-header">Preview Output</div>
            <div class="ew-preview-body">
                <div class="ew-preview-monitor">
                    {#if previewSlideText}
                        <span class="ew-preview-text">{previewSlideText}</span>
                    {:else}
                        <span class="ew-preview-empty">No slide text</span>
                    {/if}
                </div>
                <div class="ew-preview-transport">
                    <div class="ew-preview-meta">
                        <span class="ew-preview-name">{currentShow?.name || show.name || "Untitled"}</span>
                        <span class="ew-preview-count">{previewCount ? `${clampedPreviewIndex + 1} / ${previewCount}` : "0 / 0"}</span>
                    </div>
                    <div class="ew-preview-btns">
                        <button type="button" class="ew-tbtn" title="Previous slide" disabled={clampedPreviewIndex <= 0} on:click={previewPrev}>
                            <Icon id="previous" size={0.85} white />
                        </button>
                        <button type="button" class="ew-tbtn" title="Next slide" disabled={clampedPreviewIndex >= previewCount - 1} on:click={previewNext}>
                            <Icon id="next" size={0.85} white />
                        </button>
                        <button type="button" class="ew-tbtn ew-golive-btn" title="Send selected slide to Live" disabled={$outLocked || !previewCount} on:click={previewGoLive}>
                            <Icon id="play" size={0.8} white />
                            <span>Go Live</span>
                        </button>
                    </div>
                </div>
            </div>
        </div>

        <ShowNotes />

        <!-- || $showsCache[show.id || ""]?.layouts[$showsCache[show.id || ""]?.settings?.activeLayout || ""]?.timeline?.actions?.length -->
        {#if $special.timelineActive}
            <Resizeable id="timeline" side="bottom" maxWidth={DEFAULT_WIDTH} minWidth={40}>
                {#key $activeShow || layoutId}
                    <!-- || !$special.timelineActive -->
                    <Timeline type="show" isClosed={$resized.timeline <= 40} />
                {/key}
            </Resizeable>
        {/if}
    {/if}
</div>

<style>
    .double {
        height: 100%;

        display: flex;
        flex-direction: column;
        overflow: hidden;
    }

    .ew-col-header {
        height: 28px;
        min-height: 28px;
        padding: 0 10px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        background-color: var(--primary-lighter);
        border-bottom: 1px solid var(--primary-darkest);
        color: #d4d4d4;
        font-size: 12px;
        font-weight: 600;
        flex-shrink: 0;
    }
    .ew-header-edit {
        height: 20px;
        padding: 0 8px;
        border: 1px solid var(--line);
        border-radius: 3px;
        background: var(--line);
        color: #f1f5f9;
        font-size: 11px;
        font-weight: 600;
        cursor: pointer;
        flex-shrink: 0;
    }
    .ew-header-edit:hover {
        background: var(--line);
    }
    .ew-col-title {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .ew-preview-output {
        flex-shrink: 0;
        background-color: var(--primary);
        border-top: 2px solid var(--primary-darkest);
        display: flex;
        flex-direction: column;
    }
    .ew-sub-header {
        height: 22px;
        padding: 0 10px;
        display: flex;
        align-items: center;
        background-color: var(--primary-lighter);
        border-bottom: 1px solid var(--primary-darkest);
        color: #bdbdbd;
        font-size: 11px;
        font-weight: 600;
    }
    .ew-preview-body {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 8px 10px;
    }
    .ew-preview-monitor {
        width: 240px;
        max-width: 55%;
        aspect-ratio: 16 / 9;
        background-color: #000000;
        border: 1px solid var(--line);
        border-radius: 3px;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 8px;
        overflow: hidden;
        flex-shrink: 0;
    }
    .ew-preview-text {
        color: #f8fafc;
        font-size: 12px;
        line-height: 1.3;
        text-align: center;
        white-space: pre-wrap;
        word-break: break-word;
        overflow: hidden;
        display: -webkit-box;
        -webkit-line-clamp: 5;
        -webkit-box-orient: vertical;
    }
    .ew-preview-empty {
        color: #737373;
        font-size: 11px;
    }
    .ew-preview-transport {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 8px;
    }
    .ew-preview-meta {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        font-size: 12px;
        color: #d4d4d4;
    }
    .ew-preview-name {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-weight: 600;
    }
    .ew-preview-count {
        color: #9e9e9e;
        font-size: 11px;
        flex-shrink: 0;
    }
    .ew-preview-btns {
        display: flex;
        align-items: center;
        gap: 6px;
    }
    .ew-tbtn {
        height: 28px;
        min-width: 30px;
        padding: 0 8px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 5px;
        border-radius: 4px;
        border: 1px solid #4a4a4a;
        background-color: #3d3d3d;
        color: #e5e5e5;
        font-size: 11px;
        font-weight: 600;
        cursor: pointer;
    }
    .ew-tbtn:hover:not(:disabled) {
        background-color: #4a4a4a;
    }
    .ew-tbtn:disabled {
        opacity: 0.45;
        cursor: not-allowed;
    }
    .ew-golive-btn {
        background-color: #16a34a;
        border-color: #15803d;
        color: #ffffff;
    }
    .ew-golive-btn:hover:not(:disabled) {
        background-color: #15803d;
    }

    .main {
        flex: 1;
        min-height: 0;
        position: relative;
        display: flex;
        flex-direction: column;
        justify-content: center;

        overflow: auto;
    }

    .main.highlight {
        transition: border 0.1s ease;
        border: 2px solid var(--secondary);
    }
</style>
