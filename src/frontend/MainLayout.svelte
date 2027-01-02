<script lang="ts">
    import AiSession from "./ai/components/floating/AiSession.svelte"
    import LiveChatDock from "./components/chat/LiveChatDock.svelte"
    import { chatOpen } from "./components/chat/chat"
    import { activeFailure } from "./ai/failureStore"
    import { openAiConnectSafely, refreshAiKeyStatus } from "./ai/llm/llmManager"
    import { outputLive } from "./utils/updateStatus"
    import { customActionActivation } from "./components/actions/actions"
    import VerseHighlight from "./components/drawer/bible/VerseHighlight.svelte"
    import DrawTabs from "./components/draw/DrawTabs.svelte"
    import Navigation from "./components/edit/Navigation.svelte"
    import LazyLoad from "./components/helpers/LazyLoad.svelte"
    import ChatWidget from "./components/chat/ChatWidget.svelte"
    import ProfileChangerMenu from "./components/main/ProfileChangerMenu.svelte"
    import Tipbar from "./components/main/Tipbar.svelte"
    import Top from "./components/main/Top.svelte"
    import ServiceLibraryDock from "./components/main/ServiceLibraryDock.svelte"
    import LiveSermonView from "./components/drawer/bible/LiveSermonView.svelte"
    import { autopilotMode, autopilotPanelOpen } from "./components/drawer/bible/autopilot"
    import { autopilotLabel } from "./components/drawer/bible/autopilotLabel"
    import { speechModel } from "./components/drawer/bible/speechModel"
    import LiveShareButton from "./components/output/LiveShareButton.svelte"
    import UpdateNotice from "./components/main/UpdateNotice.svelte"
    import Preview from "./components/output/preview/Preview.svelte"
    import SettingsTabs from "./components/settings/SettingsTabs.svelte"
    import ProgrammeWindow from "./components/show/ProgrammeWindow.svelte"
    import Projects from "./components/show/Projects.svelte"
    import Show from "./components/show/Show.svelte"
    import MakeSong from "./components/songs/MakeSong.svelte"
    import { isUntouched } from "./components/songs/songDownloads"
    import { addToLineUp, openSongStyle } from "./components/songs/lineUp"
    import SongYtRef from "./components/songs/SongYtRef.svelte"
    import { makingSong } from "./components/songs/songsView"
    import StageLayouts from "./components/stage/StageLayouts.svelte"
    import Resizeable from "./components/system/Resizeable.svelte"
    import SplitHandle from "./components/system/SplitHandle.svelte"
    import { clampResize, safeBoundsFor } from "./utils/resize"
    import Timeline from "./components/timeline/Timeline.svelte"
    import { activeEdit, activePage, activePopup, selected, activeProfile, activeProject, activeShow, activeStage, ai, currentWindow, editMode, focusMode, loaded, os, mainView, openScripture, outputs, projectView, resized, showChangeProfileMenu, showsCache, special, projects } from "./stores"
    import { consumeOpenScripture } from "./components/drawer/bible/scripture"
    import { getFirstActiveOutput } from "./components/helpers/output"
    import { onMount } from "svelte"
    import { nameIconButtons } from "./utils/ariaLabels"
    import { trackRecentSchedules } from "./utils/recentSchedules"
    trackRecentSchedules()
    import { DEFAULT_WIDTH, newToast } from "./utils/common"

    $: page = $activePage
    $: liveSermonTab = page === "show" && $mainView === "live_sermon" && !$focusMode
    $: serviceWorkspace = page === "show" && !liveSermonTab && !$focusMode
    $: isWindows = !$currentWindow && $os.platform === "win32"

    $: currentShowName = $activeShow ? $showsCache[$activeShow.id]?.name || $activeShow.name || "Preview" : "No item selected"
    // a song from a pack or the online folder can be taken off this computer while it is unchanged
    $: openSong = $activeShow?.id && (!$activeShow.type || $activeShow.type === "show") ? $showsCache[$activeShow.id] : null
    $: removable = !!openSong?.quickAccess?.downloaded && !openSong.locked && isUntouched(openSong)

    $: lineUp = $projects[$activeProject || ""]
    $: inLineUp = !!lineUp?.shows?.some((a) => a.id === $activeShow?.id)

    function addOpenSong() {
        addToLineUp($activeShow!.id)
        newToast(`Added to the line-up: ${currentShowName}`)
    }

    function removeFromComputer() {
        selected.set({ id: "show_drawer", data: [{ id: $activeShow!.id }] })
        activePopup.set("delete_show")
    }

    $: liveSlideObj = getFirstActiveOutput($outputs)?.out?.slide
    $: liveTitle = liveSlideObj?.id === "temp" ? "Scripture" : liveSlideObj?.id ? $showsCache[liveSlideObj.id]?.name || "Live" : "Standby"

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
        setTimeout(() => customActionActivation("show_opened"), 50)
        previousId = $activeShow?.id
    }

    let viewportW = typeof window !== "undefined" ? window.innerWidth : 1366
    let viewportH = typeof window !== "undefined" ? window.innerHeight : 728
    let monitorsRowWidth = 900
    $: vp = { width: viewportW, height: viewportH }
    $: scheduleBounds = safeBoundsFor("scheduleRail", vp)
    $: previewBounds = safeBoundsFor("previewSplit", vp)
    $: libraryBounds = safeBoundsFor("libraryRow", vp)
    $: teamDrawerBounds = safeBoundsFor("teamDrawer", vp)
    $: sermonRightBounds = safeBoundsFor("sermonRight", vp)
    $: sermonTeamBounds = safeBoundsFor("sermonTeam", vp)

    $: scheduleWidth = clampResize($resized.scheduleRail ?? scheduleBounds.defaultValue, scheduleBounds)
    $: previewSplit = clampResize($resized.previewSplit ?? previewBounds.defaultValue, previewBounds)
    $: libraryHeight = clampResize($resized.libraryRow ?? libraryBounds.defaultValue, libraryBounds)
    $: teamDrawerWidth = clampResize($resized.teamDrawer ?? teamDrawerBounds.defaultValue, teamDrawerBounds)
    $: sermonRightWidth = clampResize($resized.sermonRight ?? sermonRightBounds.defaultValue, sermonRightBounds)
    $: sermonTeamHeight = clampResize($resized.sermonTeam ?? sermonTeamBounds.defaultValue, sermonTeamBounds)
</script>

<svelte:window bind:innerWidth={viewportW} bind:innerHeight={viewportH} />

<div class="column">
    {#if !$focusMode}
        <Top {isWindows} />
        <UpdateNotice />
    {/if}

    {#if serviceWorkspace}
        <!-- APPROVED J-mw-138 SERVICE LAYOUT: Schedule left | Preview + Live side-by-side top | Library Dock bottom -->
        {#if $makingSong}
            <MakeSong />
        {/if}
        <div class="service-grid" data-testid="service-workspace">
            <aside class="schedule-rail" style="width: {scheduleWidth}px">
                <div class="schedule-body">
                    {#key $activeProfile}
                        <Projects />
                    {/key}
                </div>
                <footer class="schedule-footer">
                    <button type="button" class="rail-btn" data-testid="inherit-bg-toggle" aria-pressed={Boolean($special?.inheritBackground)} title="Keep previous service item's background on items without their own background" on:click={() => special.update((s) => ({ ...s, inheritBackground: !s?.inheritBackground }))}>
                        <span>Inherit BG</span>
                        <span class="rail-pill" class:on={Boolean($special?.inheritBackground)}>{$special?.inheritBackground ? "ON" : "OFF"}</span>
                    </button>
                    <button type="button" class="rail-btn" data-autopilot on:click={() => autopilotPanelOpen.update((a) => !a)}>
                        <span>Autopilot</span>
                        <span class="rail-pill" class:on={$autopilotMode !== "off"}>{autopilotLabel($autopilotMode, $speechModel.ready)}</span>
                    </button>
                    <LiveShareButton />
                </footer>
            </aside>

            <SplitHandle id="scheduleRail" orientation="vertical" bind:value={scheduleWidth} defaultValue={scheduleBounds.defaultValue} min={scheduleBounds.min} max={scheduleBounds.max} label="Resize schedule sidebar" />

            <section class="service-main">
                <!-- TOP HALF: Preview (left) & Live (right) SIDE BY SIDE -->
                <div class="monitors-row" bind:clientWidth={monitorsRowWidth} style="grid-template-columns: {previewSplit}fr 6px {100 - previewSplit}fr">
                    <div class="monitor-card preview-card" data-testid="preview-monitor-card">
                        <header class="card-head">
                            <span class="badge preview">PREVIEW</span>
                            <span class="card-title">{currentShowName}</span>
                            {#if openSong}
                                <button type="button" class="line-up" data-testid="add-to-line-up" disabled={inLineUp} on:click={addOpenSong}>{inLineUp ? "✓ In line-up" : lineUp ? "+ Add to line-up" : "Create line-up and add"}</button>
                            {/if}
                            {#if removable}
                                <button type="button" class="remove-download" data-testid="remove-from-computer" on:click={removeFromComputer}>Remove from this computer</button>
                            {/if}
                        </header>
                        <div class="card-body">
                            {#if $activeShow?.id && (!$activeShow.type || $activeShow.type === "show")}
                                <SongYtRef showId={$activeShow.id}>
                                    {#if openSong && !openSong.locked && !openSong.reference}
                                        <button type="button" class="line-up style-open" data-testid="open-song-style" on:click={() => openSongStyle($activeShow?.id || "")}>Style and animation</button>
                                    {/if}
                                </SongYtRef>
                            {/if}
                            <Show />
                        </div>
                    </div>

                    <SplitHandle id="previewSplit" orientation="vertical" bind:value={previewSplit} defaultValue={previewBounds.defaultValue} min={previewBounds.min} max={previewBounds.max} scale={Math.max(1, monitorsRowWidth / 100)} step={5} label="Resize Preview and Live monitors" />

                    <div class="monitor-card live-card" data-testid="live-monitor-card">
                        <header class="card-head">
                            <span class="badge onair">ON AIR</span>
                            <span class="card-title">{liveTitle}</span>
                        </header>
                        <div class="card-body live-body">
                            <VerseHighlight />
                            <Preview />
                        </div>
                    </div>
                </div>

                <SplitHandle id="libraryRow" orientation="horizontal" invert={true} bind:value={libraryHeight} defaultValue={libraryBounds.defaultValue} min={libraryBounds.min} max={libraryBounds.max} label="Resize bottom library dock" />

                <!-- BOTTOM HALF: Full-width Library Dock (Songs, Scriptures, Media, Presentations, Themes, Overlays) -->
                <div class="library-row" style="height: {libraryHeight}px; flex: 0 0 auto">
                    <ServiceLibraryDock />
                </div>
            </section>

            {#if $chatOpen}
                <SplitHandle id="teamDrawer" orientation="vertical" invert={true} bind:value={teamDrawerWidth} defaultValue={teamDrawerBounds.defaultValue} min={teamDrawerBounds.min} max={teamDrawerBounds.max} label="Resize chat panel" />
                <aside class="team-drawer" style="width: {teamDrawerWidth}px" data-testid="team-chat-drawer" aria-label="Chat">
                    <div class="team-drawer-inner">
                        <header class="team-head">
                            <span>Chat</span>
                            <button type="button" class="team-close" aria-label="Close chat" on:click={() => chatOpen.set(false)}>×</button>
                        </header>
                        <div class="team-body">
                            <LiveChatDock />
                        </div>
                    </div>
                </aside>
            {/if}
        </div>
    {:else if liveSermonTab}
        <!-- APPROVED J-mw-138 LIVE SERMON LAYOUT: Live Sermon (left+center) | Live Monitor + Team & Stage (right) -->
        <div class="sermon-grid">
            <div class="sermon-center">
                <LiveSermonView />
            </div>
            <SplitHandle id="sermonRight" orientation="vertical" invert={true} bind:value={sermonRightWidth} defaultValue={sermonRightBounds.defaultValue} min={sermonRightBounds.min} max={sermonRightBounds.max} label="Resize Live Sermon monitor panel" />
            <aside class="sermon-right" style="width: {sermonRightWidth}px">
                <div class="sermon-live-card" style="flex: 1">
                    <header class="card-head">
                        <span class="badge onair">ON AIR</span>
                        <span class="card-title">{liveTitle}</span>
                    </header>
                    <div class="card-body live-body">
                        <VerseHighlight />
                        <Preview />
                    </div>
                </div>
                <SplitHandle id="sermonTeam" orientation="horizontal" invert={true} bind:value={sermonTeamHeight} defaultValue={sermonTeamBounds.defaultValue} min={sermonTeamBounds.min} max={sermonTeamBounds.max} label="Resize Live Sermon chat dock" />
                <div class="sermon-team-card" style="height: {sermonTeamHeight}px; flex: 0 0 auto">
                    <LiveChatDock />
                </div>
            </aside>
        </div>
    {:else}
        <!-- Edit / Stage / Draw / Settings / Focus full pages -->
        <div class="row">
            {#if !$focusMode}
                <Resizeable id="leftPanel">
                    <div class="left">
                        {#if page === "edit"}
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
                {#if $focusMode}
                    <LazyLoad component={() => import("./components/show/focus/FocusMode.svelte")} show={$focusMode} />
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

            {#if !$focusMode}
                <Resizeable id="rightPanel" let:width side="right" defaultWidth={360} maxWidth={720}>
                    <div class="right" class:row={page !== "stage" && width > DEFAULT_WIDTH * 1.8}>
                        {#if page !== "stage"}
                            <div class="live">
                                <Preview />
                            </div>
                        {/if}
                        {#if page === "edit"}
                            {#if $activeEdit.type === "media" || $activeEdit.type === "camera"}
                                <LazyLoad component={() => import("./components/edit/MediaTools.svelte")} show={$activeEdit.type === "media" || $activeEdit.type === "camera"} />
                            {:else if $activeEdit.type === "audio"}
                                <LazyLoad component={() => import("./components/edit/AudioTools.svelte")} show={$activeEdit.type === "audio"} />
                            {:else if $activeEdit.type === "effect"}
                                <LazyLoad component={() => import("./components/edit/EffectTools.svelte")} show={$activeEdit.type === "effect"} />
                            {:else if $activeEdit.type === "scene"}
                                <LazyLoad component={() => import("./components/edit/SceneTools.svelte")} show={$activeEdit.type === "scene"} />
                            {:else if $activeEdit.type === "overlay" || $activeEdit.type === "template" || $showsCache[$activeShow?.id || ""]}
                                {#if ($activeEdit.type || "show") === "show" && $editMode !== "default"}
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
            {/if}
        </div>
    {/if}

    {#if page === "show" && $special.projectTimelineActive && $activeProject && !$projectView}
        <div class="bottom">
            <Resizeable id="project_timeline" side="bottom" maxWidth={DEFAULT_WIDTH} minWidth={40}>
                {#key $activeProject}
                    <Timeline type="project" isClosed={$resized.project_timeline <= 40} />
                {/key}
            </Resizeable>
        </div>
    {/if}

    {#if $showChangeProfileMenu && $activeProfile !== null}
        <ProfileChangerMenu />
    {/if}

    <ProgrammeWindow />
    <ChatWidget docked={serviceWorkspace || liveSermonTab} />
    {#if $ai.enabled}
        <AiSession />
    {/if}
    <Tipbar />
</div>

<style>
    .line-up {
        margin-left: auto;
        font: inherit;
        font-size: 12px;
        font-weight: bold;
        white-space: nowrap;
        color: var(--textInvert);
        background: var(--secondary);
        border: 1px solid var(--secondary);
        border-radius: 6px;
        padding: 2px 10px;
        cursor: pointer;
    }
    .line-up:disabled {
        color: var(--text-muted);
        background: none;
        border-color: var(--primary-lighter);
        cursor: default;
    }
    .style-open {
        flex-shrink: 0;
    }
    .line-up + .remove-download {
        margin-left: 6px;
    }
    .remove-download {
        margin-left: auto;
        font: inherit;
        font-size: 12px;
        color: var(--text);
        background: none;
        border: 1px solid var(--primary-lighter);
        border-radius: 6px;
        padding: 2px 8px;
        cursor: pointer;
    }
    .column {
        display: flex;
        flex-direction: column;
        height: 100%;
        background: var(--bg-base, #0b0e14);
    }

    /* APPROVED SERVICE LAYOUT */
    .service-grid {
        position: relative;
        flex: 1;
        min-height: 0;
        display: flex;
        overflow: hidden;
        background: var(--bg-base, #0b0e14);
    }

    .schedule-rail {
        width: 248px;
        min-width: 180px;
        flex-shrink: 0;
        display: flex;
        flex-direction: column;
        background: var(--bg-panel, #121620);
        border-right: 1px solid var(--line, rgba(255, 255, 255, 0.075));
        overflow: hidden;
    }
    .schedule-body {
        flex: 1;
        min-height: 0;
        display: flex;
        flex-direction: column;
        overflow: hidden;
    }
    .schedule-footer {
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding: 10px;
        border-top: 1px solid var(--line, rgba(255, 255, 255, 0.075));
        background: rgba(255, 255, 255, 0.015);
    }
    .rail-btn {
        display: flex;
        align-items: center;
        justify-content: space-between;
        height: 32px;
        padding: 0 10px;
        border-radius: 7px;
        border: 1px solid var(--line, rgba(255, 255, 255, 0.075));
        background: var(--bg-elevated, #181d2a);
        color: var(--text, #f1f5f9);
        font: inherit;
        font-size: 12px;
        font-weight: 500;
        cursor: pointer;
    }
    .rail-btn:hover {
        border-color: var(--line-strong, rgba(255, 255, 255, 0.14));
    }
    .rail-pill {
        font-size: 10.5px;
        font-weight: 600;
        padding: 1px 7px;
        border-radius: 99px;
        background: rgba(255, 255, 255, 0.06);
        color: var(--text-muted, #94a3b8);
    }
    .rail-pill.on {
        background: rgba(45, 212, 191, 0.16);
        color: #2dd4bf;
    }

    .service-main {
        flex: 1;
        min-width: 0;
        min-height: 0;
        display: flex;
        flex-direction: column;
        gap: 4px;
        padding: 10px;
        overflow: hidden;
    }

    .monitors-row {
        flex: 1;
        min-height: 180px;
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 4px;
        overflow: hidden;
    }

    .library-row {
        min-height: 160px;
        display: flex;
        flex-direction: column;
        overflow: hidden;
    }

    .monitor-card {
        display: flex;
        flex-direction: column;
        min-width: 0;
        min-height: 0;
        background: var(--bg-panel, #121620);
        border: 1px solid var(--line, rgba(255, 255, 255, 0.075));
        border-radius: 12px;
        overflow: hidden;
    }
    .card-head {
        display: flex;
        align-items: center;
        gap: 8px;
        height: 36px;
        min-height: 36px;
        padding: 0 12px;
        border-bottom: 1px solid var(--line, rgba(255, 255, 255, 0.075));
        background: rgba(255, 255, 255, 0.015);
    }
    .badge {
        font-size: 10px;
        font-weight: 700;
        letter-spacing: 0.05em;
        padding: 2px 7px;
        border-radius: 5px;
        flex-shrink: 0;
    }
    .badge.preview {
        background: rgba(245, 158, 11, 0.16);
        color: #fbbf24;
    }
    .badge.onair {
        background: #10b981;
        color: #042f2e;
    }
    .card-title {
        font-size: 12.5px;
        font-weight: 600;
        color: var(--text, #f1f5f9);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .card-body {
        flex: 1;
        min-height: 0;
        display: flex;
        flex-direction: column;
        overflow: hidden;
    }
    .live-body {
        overflow-y: auto;
    }

    /* Docked Team & AI Chat drawer (flex sibling so it never covers monitors or Chord Book tab) */
    .team-drawer {
        flex-shrink: 0;
        margin: 10px 10px 10px 0;
        width: 340px;
        display: flex;
        flex-direction: column;
        background: var(--bg-panel, #121620);
        border: 1px solid var(--line-strong, rgba(255, 255, 255, 0.14));
        border-radius: 12px;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
        overflow: hidden;
    }
    .team-drawer-inner {
        display: flex;
        flex-direction: column;
        flex: 1;
        min-width: 0;
        min-height: 0;
    }
    .team-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        height: 38px;
        padding: 0 12px;
        border-bottom: 1px solid var(--line, rgba(255, 255, 255, 0.075));
        font-size: 12.5px;
        font-weight: 600;
    }
    .team-close {
        width: 26px;
        height: 26px;
        border-radius: 6px;
        border: 1px solid var(--line, rgba(255, 255, 255, 0.075));
        background: var(--bg-elevated, #181d2a);
        color: var(--text, #f1f5f9);
        font-size: 16px;
        cursor: pointer;
    }
    .team-body {
        flex: 1;
        min-height: 0;
        display: flex;
        flex-direction: column;
        overflow: hidden;
    }

    /* LIVE SERMON 3-COLUMN LAYOUT */
    .sermon-grid {
        flex: 1;
        min-height: 0;
        display: flex;
        overflow: hidden;
        background: var(--bg-base, #0b0e14);
    }
    .sermon-center {
        flex: 1;
        min-width: 0;
        min-height: 0;
        display: flex;
        flex-direction: column;
    }
    .sermon-right {
        width: 370px;
        min-width: 320px;
        flex-shrink: 0;
        display: flex;
        flex-direction: column;
        gap: 10px;
        padding: 12px 12px 12px 0;
        overflow: hidden;
    }
    .sermon-live-card,
    .sermon-team-card {
        display: flex;
        flex-direction: column;
        min-height: 0;
        background: var(--bg-panel, #121620);
        border: 1px solid var(--line, rgba(255, 255, 255, 0.075));
        border-radius: 12px;
        overflow: hidden;
    }
    .sermon-live-card {
        flex: 1.15;
    }
    .sermon-team-card {
        flex: 0.85;
    }

    /* Non-service pages (Edit / Stage / Draw / Settings) */
    .row {
        flex: 1;
        display: flex;
        justify-content: space-between;
        overflow: hidden;
    }
    .center {
        position: relative;
        flex: 1;
        background-color: var(--primary);
        border-inline-start: 1px solid var(--line);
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
    .live {
        display: contents;
    }
    .bottom {
        display: flex;
        flex-direction: column;
    }
</style>
