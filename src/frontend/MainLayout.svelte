<script lang="ts">
    import AiFloating from "./ai/components/floating/AiFloating.svelte"
    import LiveChatDock from "./components/chat/LiveChatDock.svelte"
    import { activeFailure } from "./ai/failureStore"
    import { openAiConnectSafely, refreshAiKeyStatus } from "./ai/llm/llmManager"
    import { outputLive } from "./utils/updateStatus"
    import { customActionActivation } from "./components/actions/actions"
    import DrawTabs from "./components/draw/DrawTabs.svelte"
    import Navigation from "./components/edit/Navigation.svelte"
    import LazyLoad from "./components/helpers/LazyLoad.svelte"
    import ChatWidget from "./components/chat/ChatWidget.svelte"
    import ProfileChangerMenu from "./components/main/ProfileChangerMenu.svelte"
    import Tipbar from "./components/main/Tipbar.svelte"
    import Top from "./components/main/Top.svelte"
    import NavTabs from "./components/main/NavTabs.svelte"
    import Inspector from "./components/songs/Inspector.svelte"
    import SongCenter from "./components/songs/SongCenter.svelte"
    import SongList from "./components/songs/SongList.svelte"
    import LiveSermonView from "./components/drawer/bible/LiveSermonView.svelte"
    import SlidePreview from "./components/output/SlidePreview.svelte"
    import LiveTransport from "./components/output/LiveTransport.svelte"
    import UpdateNotice from "./components/main/UpdateNotice.svelte"
    import Preview from "./components/output/preview/Preview.svelte"
    import SettingsTabs from "./components/settings/SettingsTabs.svelte"
    import ProgrammeWindow from "./components/show/ProgrammeWindow.svelte"
    import Projects from "./components/show/Projects.svelte"
    import Show from "./components/show/Show.svelte"
    import ShowMediaStrip from "./components/show/ShowMediaStrip.svelte"
    import StageLayouts from "./components/stage/StageLayouts.svelte"
    import Resizeable from "./components/system/Resizeable.svelte"
    import Timeline from "./components/timeline/Timeline.svelte"
    import { activeEdit, activePage, activePopup, activeProfile, activeProject, activeShow, activeStage, ai, currentWindow, drawer, editMode, focusMode, loaded, os, mainView, openScripture, projectView, resized, showChangeProfileMenu, showsCache, special } from "./stores"
    import { consumeOpenScripture } from "./components/drawer/bible/scripture"
    import { onMount } from "svelte"
    import { nameIconButtons } from "./utils/ariaLabels"
    import { trackRecentSchedules } from "./utils/recentSchedules"
    trackRecentSchedules()
    import { DEFAULT_WIDTH, newToast } from "./utils/common"

    $: page = $activePage
    $: songsTab = page === "show" && $mainView === "songs" && !$focusMode
    $: liveSermonTab = page === "show" && $mainView === "live_sermon" && !$focusMode
    $: isWindows = !$currentWindow && $os.platform === "win32"
    // Scripture, Media, and More library views open the library full height: the live column stays beside it
    $: library = page === "show" && !$focusMode && ($mainView === "scripture" || $mainView === "media" || $mainView === "more_drawer")
    // M5: Keep drawer available (closed by default) on Show so media/themes/overlays can be dragged onto slides
    $: showClosedDrawer = page === "show" && $mainView === "show" && !$focusMode
    let prevLibrary = false
    $: if (prevLibrary && showClosedDrawer) {
        drawer.update((d) => ({ height: 40, stored: d.stored ?? (d.height > 40 ? d.height : null) }))
    }
    $: prevLibrary = library

    // C1: Always consume play=true openScripture requests from ANY page (Songs, Show, Stage, Settings, Focus)
    $: if ($openScripture?.play) {
        const req = $openScripture
        openScripture.set(null)
        void consumeOpenScripture(req)
    }

    // M2 + 098 H4: Surface all reported failures (mic, ai_key, output_screen, web_remote) safely
    let lastHandledFailureId = ""
    $: if ($activeFailure && $activeFailure.id !== lastHandledFailureId) {
        lastHandledFailureId = $activeFailure.id
        if ($outputLive) newToast(`${$activeFailure.title}: ${$activeFailure.detail}`)
        else if ($activePopup !== "something_failed") activePopup.set("something_failed")
    }

    onMount(() => nameIconButtons(document.body))

    let checkedAiPrompt = false
    $: if ($loaded && !checkedAiPrompt) {
        checkedAiPrompt = true
        void maybePromptAiConnect()
    }
    async function maybePromptAiConnect() {
        if ($ai?.hideConnectPrompt || $outputLive || $activePopup) return
        const status = await refreshAiKeyStatus()
        if (status && !status.connected && !$outputLive && !$activePopup && !$ai?.hideConnectPrompt) {
            openAiConnectSafely()
        }
    }

    let previousId = ""
    $: if ($activeShow?.id !== previousId) showOpened()
    function showOpened() {
        if (!$activeShow?.id || $activeShow?.type !== "show") return

        // allow show to actually open before triggering
        setTimeout(() => customActionActivation("show_opened"), 50)
        previousId = $activeShow?.id
    }
</script>

<div class="column" class:library>
    {#if !$focusMode}
        <Top {isWindows} />
        <NavTabs />
        <UpdateNotice />
    {/if}
    <div class="row">
        {#if !liveSermonTab}
        <Resizeable id="leftPanel">
            <div class="left">
                {#if songsTab}
                    <SongList />
                {:else if page === "show"}
                    {#key $activeProfile}
                        <Projects />
                    {/key}
                {:else if page === "edit"}
                    <Navigation />
                {:else if page === "stage"}
                    <StageLayouts />
                {:else if page === "draw"}
                    <DrawTabs />
                {:else if page === "settings"}
                    <SettingsTabs />
                {/if}
            </div>
        </Resizeable>
        {/if}

        <div class="center">
            {#if liveSermonTab}
                <LiveSermonView />
            {:else if songsTab}
                <SongCenter />
            {:else if page === "show"}
                {#if $focusMode}
                    <LazyLoad component={() => import("./components/show/focus/FocusMode.svelte")} show={$focusMode} />
                {:else}
                    <div class="show-stack">
                        <div class="show-main"><Show /></div>
                        {#if $mainView === "show"}
                            <ShowMediaStrip />
                        {/if}
                    </div>
                {/if}
            {:else if page === "edit"}
                <LazyLoad component={() => import("./components/edit/Editor.svelte")} show={page === "edit"} />
            {:else if page === "draw"}
                <LazyLoad component={() => import("./components/draw/Slide.svelte")} show={page === "draw"} />
            {:else if page === "settings"}
                <LazyLoad component={() => import("./components/settings/Settings.svelte")} show={page === "settings"} />
            {:else if page === "stage"}
                <LazyLoad component={() => import("./components/stage/StageLayout.svelte")} show={page === "stage"} />
            {/if}
        </div>

        <Resizeable id="rightPanel" let:width side="right" defaultWidth={420} maxWidth={760}>
            <div class="right" class:ew-live-col={page === "show" && !$focusMode} class:row={page !== "show" && page !== "stage" && width > DEFAULT_WIDTH * 1.8}>
                <!-- one column beside the tools when the panel is wide; Stage layouts uses dedicated 3-column layout -->
                {#if page !== "stage"}
                <div class="live">
                    <Preview />
                    {#if page === "show" && !songsTab && !$focusMode}
                        <SlidePreview />
                    {/if}
                    <LiveTransport goLive={!songsTab} />
                    {#if !$focusMode}
                        <LiveChatDock />
                    {/if}
                </div>
                {/if}
                {#if page === "show"}
                    <!-- Live column; ShowTools hidden in main grid -->
                    {#if !$focusMode}
                        <Inspector library={songsTab} />
                    {/if}
                {:else if page === "edit"}
                    {#if $activeEdit.type === "media" || $activeEdit.type === "camera"}
                        <LazyLoad component={() => import("./components/edit/MediaTools.svelte")} show={$activeEdit.type === "media" || $activeEdit.type === "camera"} />
                    {:else if $activeEdit.type === "audio"}
                        <LazyLoad component={() => import("./components/edit/AudioTools.svelte")} show={$activeEdit.type === "audio"} />
                    {:else if $activeEdit.type === "effect"}
                        <LazyLoad component={() => import("./components/edit/EffectTools.svelte")} show={$activeEdit.type === "effect"} />
                    {:else if $activeEdit.type === "scene"}
                        <LazyLoad component={() => import("./components/edit/SceneTools.svelte")} show={$activeEdit.type === "scene"} />
                    {:else if $activeEdit.type === "overlay" || $activeEdit.type === "template" || $showsCache[$activeShow?.id || ""]}
                        {#if $focusMode || (($activeEdit.type || "show") === "show" && $editMode !== "default")}
                            <!-- show nothing -->
                        {:else}
                            <LazyLoad component={() => import("./components/edit/EditTools.svelte")} show={!$focusMode} />
                        {/if}
                    {/if}
                {:else if page === "draw"}
                    <LazyLoad component={() => import("./components/draw/DrawSettings.svelte")} show={page === "draw"} />
                {:else if page === "stage" && $activeStage.id}
                    <LazyLoad component={() => import("./components/stage/StageTools.svelte")} show={page === "stage" && !!$activeStage.id} />
                {:else if page === "settings"}
                    <LazyLoad component={() => import("./components/settings/SettingsTools.svelte")} show={page === "settings"} />
                {/if}
            </div>
        </Resizeable>
    </div>

    <div class="bottom">
    {#if page === "show" && $special.projectTimelineActive && $activeProject && !$projectView}
        <Resizeable id="project_timeline" side="bottom" maxWidth={DEFAULT_WIDTH} minWidth={40}>
            {#key $activeProject}
                <Timeline type="project" isClosed={$resized.project_timeline <= 40} />
            {/key}
        </Resizeable>
    {/if}

    <!-- Keep drawer mounted on Show (closed by default for M5 drag-to-slide), library tabs, and Edit -->
    {#if $loaded && (library || page === "edit" || showClosedDrawer)}
        <LazyLoad component={() => import("./components/drawer/Drawer.svelte")} show={$loaded && (library || page === "edit" || showClosedDrawer)} />
    {/if}
    </div>

    {#if $showChangeProfileMenu && $activeProfile !== null}
        <ProfileChangerMenu />
    {/if}

    <ProgrammeWindow />

    <ChatWidget />
    {#if $ai.enabled}
        <AiFloating />
    {/if}

    <Tipbar />
</div>

<style>
    .column,
    .row {
        display: flex;
        justify-content: space-between;
        /* background: var(--primary-darker); */
    }

    .column {
        flex-direction: column;
        height: 100%;
    }

    .row {
        flex: 1;
        overflow: hidden;
    }

    .bottom {
        display: flex;
        flex-direction: column;
    }
    .column.library {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr) auto;
        grid-template-rows: auto auto minmax(0, 1fr) auto;
    }
    .column.library > :global(*) {
        grid-column: 1 / -1;
        min-width: 0;
    }
    .column.library > .row {
        display: contents;
    }
    .column.library > .row > :global(*) {
        grid-row: 3;
        min-height: 0;
    }
    .column.library > .row > :global(:last-child) {
        grid-column: 3;
        grid-row: 3 / 5;
        display: flex;
    }
    .column.library > .bottom {
        grid-column: 1 / 3;
        grid-row: 4;
    }

    .right.row {
        flex-direction: row-reverse;
    }
    .live {
        display: contents;
    }
    .right.row .live {
        display: flex;
        flex-direction: column;
        flex: 1;
        min-width: 0;
        overflow-y: auto;
    }
    /* long option names wrap, they are never cut off */
    .right :global(.label-text) {
        white-space: normal;
    }
    .right.ew-live-col {
        background-color: var(--primary);
        border-inline-start: 2px solid var(--primary-darkest);
    }
    .center {
        position: relative;

        flex: 1;
        background-color: var(--primary);
        border-inline-start: 2px solid var(--primary-darkest);
        overflow: hidden;

        scroll-behavior: smooth;
    }
    .show-stack {
        display: flex;
        flex-direction: column;
        height: 100%;
        min-height: 0;
    }
    .show-main {
        flex: 1;
        min-height: 0;
        display: flex;
        flex-direction: column;
        overflow: hidden;
    }

    .left,
    .right {
        position: relative;

        display: flex;
        flex-direction: column;
        flex: 1;
        justify-content: space-between;
        overflow: hidden;
    }

    .right :global(.border) {
        border-top: 2px solid var(--primary-lighter);
    }
    .right.row :global(.border) {
        border: none;
        border-inline-end: 2px solid var(--primary-lighter);
        min-width: 50%;
        position: relative; /* its floating buttons must not land on the live controls */
    }

    .right.row :global(.textfield .picker) {
        left: unset !important;
        right: 0;
    }
</style>
