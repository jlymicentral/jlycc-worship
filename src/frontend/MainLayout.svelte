<script lang="ts">
    import AiFloating from "./ai/components/floating/AiFloating.svelte"
    import LiveChatDock from "./components/chat/LiveChatDock.svelte"
    import { chatOpen } from "./components/chat/chat"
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
    import SongYtRef from "./components/songs/SongYtRef.svelte"
    import { makingSong } from "./components/songs/songsView"
    import StageLayouts from "./components/stage/StageLayouts.svelte"
    import Resizeable from "./components/system/Resizeable.svelte"
    import Timeline from "./components/timeline/Timeline.svelte"
    import {
        activeEdit,
        activePage,
        activePopup,
        activeProfile,
        activeProject,
        activeShow,
        activeStage,
        ai,
        currentWindow,
        editMode,
        focusMode,
        loaded,
        os,
        mainView,
        openScripture,
        outputs,
        projectView,
        resized,
        showChangeProfileMenu,
        showsCache,
        special
    } from "./stores"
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
</script>

<div class="column">
    {#if !$focusMode}
        <Top {isWindows} />
        <UpdateNotice />
    {/if}

    {#if serviceWorkspace}
        <!-- APPROVED J-mw-138 SERVICE LAYOUT: Schedule left | Preview + Live side-by-side top | Library Dock bottom -->
        <div class="service-grid" data-testid="service-workspace">
            <aside class="schedule-rail">
                <div class="schedule-body">
                    {#key $activeProfile}
                        <Projects />
                    {/key}
                </div>
                <footer class="schedule-footer">
                    <button
                        type="button"
                        class="rail-btn"
                        data-testid="inherit-bg-toggle"
                        aria-pressed={Boolean($special?.inheritBackground)}
                        title="Keep previous service item's background on items without their own background"
                        on:click={() => special.update((s) => ({ ...s, inheritBackground: !s?.inheritBackground }))}
                    >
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

            <section class="service-main">
                <!-- TOP HALF: Preview (left) & Live (right) SIDE BY SIDE -->
                <div class="monitors-row">
                    <div class="monitor-card preview-card" data-testid="preview-monitor-card">
                        <header class="card-head">
                            <span class="badge preview">{$makingSong ? "NEW SONG" : "PREVIEW"}</span>
                            <span class="card-title">{$makingSong ? "Create a new song" : currentShowName}</span>
                        </header>
                        <div class="card-body" class:making-song={$makingSong}>
                            {#if $makingSong}
                                <MakeSong />
                            {:else}
                                {#if $activeShow?.id && (!$activeShow.type || $activeShow.type === "show")}
                                    <SongYtRef showId={$activeShow.id} songTitle={currentShowName} />
                                {/if}
                                <Show />
                            {/if}
                        </div>
                    </div>

                    <div class="monitor-card live-card" data-testid="live-monitor-card">
                        <header class="card-head">
                            <span class="badge onair">ON AIR</span>
                            <span class="card-title">{liveTitle}</span>
                        </header>
                        <div class="card-body live-body">
                            <Preview />
                        </div>
                    </div>
                </div>

                <!-- BOTTOM HALF: Full-width Library Dock (Songs, Scriptures, Media, Presentations, Themes, Overlays) -->
                <div class="library-row">
                    <ServiceLibraryDock />
                </div>
            </section>

            {#if $chatOpen}
                <aside class="team-drawer" data-testid="team-chat-drawer" aria-label="Team and AI chat">
                    <header class="team-head">
                        <span>Team &amp; AI Chat</span>
                        <button type="button" class="team-close" aria-label="Close Team chat" on:click={() => chatOpen.set(false)}>×</button>
                    </header>
                    <div class="team-body">
                        <LiveChatDock />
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
            <aside class="sermon-right">
                <div class="sermon-live-card">
                    <header class="card-head">
                        <span class="badge onair">ON AIR</span>
                        <span class="card-title">{liveTitle}</span>
                    </header>
                    <div class="card-body live-body">
                        <Preview />
                    </div>
                </div>
                <div class="sermon-team-card">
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
    <ChatWidget />
    {#if $ai.enabled}
        <AiFloating />
    {/if}
    <Tipbar />
</div>

<style>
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
        min-width: 220px;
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
        gap: 10px;
        padding: 10px;
        overflow: hidden;
    }

    .monitors-row {
        flex: 1.08;
        min-height: 220px;
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 10px;
        overflow: hidden;
    }

    .library-row {
        flex: 0.92;
        min-height: 230px;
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
    .card-body.making-song,
    .live-body {
        overflow-y: auto;
    }

    /* Slide-over Team & AI Chat drawer */
    .team-drawer {
        position: absolute;
        top: 10px;
        right: 10px;
        bottom: 10px;
        width: 340px;
        z-index: 45;
        display: flex;
        flex-direction: column;
        background: var(--bg-panel, #121620);
        border: 1px solid var(--line-strong, rgba(255, 255, 255, 0.14));
        border-radius: 12px;
        box-shadow: 0 18px 48px rgba(0, 0, 0, 0.65);
        overflow: hidden;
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
