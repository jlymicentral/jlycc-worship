<script lang="ts">
    import { isSongShow } from "../../show/twoLines"
    import { editSongData } from "../songs/songsView"
    import { getPlainEditorText } from "./getTextEditor"
    import { setOutput } from "../helpers/output"
    import { categories, activeEdit, activePage, activeProject, activeShow, autoOpenedTimeline, outLocked, projects, resized, showsCache, special, templateApplied } from "../../stores"
    import { DEFAULT_WIDTH } from "../../utils/common"
    import Capture from "../drawer/live/Capture.svelte"
    import NdiStream from "../drawer/live/NDIStream.svelte"
    import { createGlobalTimerFromLocalTimer } from "../drawer/timers/timers"
    import HoverButton from "../inputs/HoverButton.svelte"
    import Splash from "../main/Splash.svelte"
    import Camera from "../output/Camera.svelte"
    import { previewSlide } from "../output/slidePreview"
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
    $: isShowItem = !!show && (show.type || "show") === "show"
    $: headerTitle = show ? currentShow?.name || show.name || "Item" : "Slides"

    function openEditor() {
        if (!isShowItem || !show?.id) return
        // songs open in the song dialog, which has the slide editor behind one button
        const full = $showsCache[show.id]
        if (full && !full.locked && isSongShow(full, $categories)) return editSongData(show.id, full, getPlainEditorText(show.id))
        activeEdit.set({ type: "show", slide: $previewSlide ?? 0, items: [], showId: show.id })
        activePage.set("edit")
    }
</script>

<div class="double">
    {#if isShowItem && show?.id}
        <div class="ew-col-header">
            <span class="ew-col-title">{headerTitle}</span>
            <button type="button" class="ew-header-edit" title="Edit song in Song Editor" on:click={openEditor}>Edit</button>
        </div>
    {/if}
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
            <div class="empty-preview-hint">
                <p>Select a song, verse, or slide below to preview.</p>
                <span>Press Go Live (Alt+L) anytime to send it to the screen.</span>
            </div>
        {/if}
    </div>

    {#if show && (show.type || "show") === "show"}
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
    .empty-preview-hint {
        flex: 1;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 6px;
        padding: 20px;
        text-align: center;
        color: var(--text-muted, #94a3b8);
    }
    .empty-preview-hint p {
        margin: 0;
        font-size: 13px;
        font-weight: 500;
        white-space: normal;
        overflow: visible;
    }
    .empty-preview-hint span {
        font-size: 11.5px;
        color: var(--text-subtle, #64748b);
    }
    .ew-header-edit:hover {
        background: var(--line);
    }
    .ew-col-title {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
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
