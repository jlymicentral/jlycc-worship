<script lang="ts">
    import { checkSpeechModel, speechModel } from "../drawer/bible/speechModel"
    import { autopilotLabel } from "../drawer/bible/autopilotLabel"
    import { onMount } from "svelte"
    onMount(() => void checkSpeechModel())
    import { rememberMenuTarget } from "../../utils/buttonMenu"
    import { slide } from "svelte/transition"
    import { hasAlertsUpdate } from "../../../electron/updateLogic"
    import { activeDrawerTab, activeEdit, activePage, activePopup, activeProfile, activeProject, activeShow, cloudUsers, dictionary, disabledServers, drawerTabsData, mainView, outLocked, outputDisplay, outputs, profiles, projects, projectView, quickSearchActive, saved, settingsTab, showRecentlyUsedProjects, special } from "../../stores"
    import { keyTip, pageTabKey } from "../../utils/keytips"
    import { listenUpdateStatus, updateStatus } from "../../utils/updateStatus"
    import { getCloudUsers } from "../../utils/cloudSync"
    import { translateText } from "../../utils/language"
    import { save } from "../../utils/save"
    import { DEFAULT_DISPLAY_NAME } from "../../utils/SocketHelper"
    import { settingsTabs } from "../../values/tabs"
    import { history, redo, undo } from "../helpers/history"
    import Icon from "../helpers/Icon.svelte"
    import { isOutCleared, toggleOutputs } from "../helpers/output"
    import T from "../helpers/T.svelte"
    import { chatOpen, liveQuickMessage, toggleChat, unreadChatCount } from "../chat/chat"
    import { liveDockTab } from "../chat/teamChatStore"
    import { pendingMcpSteps } from "../../ai/command/commandHistory"
    import { autopilotMode, autopilotPanelOpen } from "../drawer/bible/autopilot"
    import ListenPanel from "../drawer/bible/ListenPanel.svelte"
    import MicButton from "../../ai/components/floating/MicButton.svelte"
    import { listenStore, toggleListenPanel } from "../drawer/bible/listenStore"
    import OpenProgrammeModal from "../show/OpenProgrammeModal.svelte"
    import EwExtrasModal from "./popups/EwExtrasModal.svelte"
    import HelpGuide from "./HelpGuide.svelte"
    import { helpGuideOpen } from "../../utils/helpContent"
    import { firstRunGuideOpen } from "../../utils/firstRunGuide"
    import LineIcon from "./LineIcon.svelte"
    import DownloadsButton from "./DownloadsButton.svelte"
    import { openNavTab } from "../../utils/nav"
    import { reportFailure } from "../../ai/failureStore"
    import { triggerGoLive } from "../../utils/goLiveTrigger"
    import { clearedSlides, toggleClearSlide } from "../output/clear"
    import { blackoutActive, failSafeActive, logoActive, toggleBlackout, toggleFailSafe } from "../output/failSafe"

    export let isWindows = false

    let programmeModalOpen = false
    let moreOpen = false
    $: profile = $profiles[$activeProfile || ""]
    $: settingsDisabled = Object.keys(profile?.access.settings || {}).length >= settingsTabs.length
    $: physicalOutputWindows = Object.values($outputs).filter((a) => a.enabled && !a.invisible)
    $: activeOutputCount = Object.values($outputs).filter((a) => a.enabled).length
    $: remoteEnabled = $disabledServers?.remote !== true

    $: slideCleared = isOutCleared("slide", $outputs)
    $: canShowAgain = slideCleared && !!$clearedSlides

    let confirm = false
    let disableClick = false
    let cancelConfirmTimeout: NodeJS.Timeout | null = null

    listenUpdateStatus()
    $: hasUpdateBadge = hasAlertsUpdate($updateStatus)

    $: isLiveSermon = $activePage === "show" && $mainView === "live_sermon"
    $: isServiceMode = $activePage === "show" && !isLiveSermon

    function switchMode(mode: "service" | "live_sermon") {
        moreOpen = false
        if (mode === "live_sermon") openNavTab("live_sermon", Math.max(300, window.innerHeight - 96))
        else openNavTab("show", 0)
    }

    function handleGoLive() {
        triggerGoLive()
    }

    function toggleOutput(e: any) {
        if (cancelConfirmTimeout) clearTimeout(cancelConfirmTimeout)

        if (!$outputDisplay && !physicalOutputWindows.length) {
            openOutputSettings()
            return
        }

        const forceKey = e.ctrlKey || e.metaKey

        if (!$outputDisplay || confirm) {
            if (confirm) {
                disableClick = true
                setTimeout(() => (disableClick = false), 800)
            }

            confirm = false
            toggleOutputs(null, { force: forceKey })
            return
        }

        if (forceKey) return

        confirm = true
        cancelConfirmTimeout = setTimeout(() => {
            confirm = false
        }, 1800)
    }

    function openOutputSettings() {
        reportFailure("output_screen", "No output display connected", "Connect an external monitor or projector, then choose it in Settings > Display.")
        settingsTab.set("display_settings")
        activePage.set("settings")
    }

    function handleSave() {
        moreOpen = false
        save()
    }

    function handleRemote() {
        if (settingsDisabled) return
        moreOpen = false
        settingsTab.set("connection")
        activePage.set("settings")
    }

    function openService() {
        moreOpen = false
        openNavTab("show", 0)
        activeProject.set(null)
        projectView.set(true)
    }

    function openSettings() {
        if (settingsDisabled) return
        moreOpen = false
        settingsTab.set("general")
        activePage.set("settings")
    }

    function handleAlerts() {
        moreOpen = false
        activePopup.set("alert")
    }

    // Team and AI share one panel; a waiting AI confirmation opens it on the AI tab
    function openChat() {
        if ($pendingMcpSteps.length && !($chatOpen && $liveDockTab === "ai")) {
            liveDockTab.set("ai")
            if ($chatOpen) return
        }
        toggleChat()
    }

    function openTimers() {
        moreOpen = false
        activePage.set("show")
        mainView.set("show")
        activeDrawerTab.set("functions")
        drawerTabsData.update((a) => {
            a.functions = { ...(a.functions || { enabled: true }), activeSubTab: "timer" }
            return a
        })
    }

    function openLibraryTab(tab: "shows" | "templates" | "overlays" | "calendar" | "functions" | "audio", subTab?: string) {
        moreOpen = false
        activePage.set("show")
        mainView.set("show")
        activeDrawerTab.set(tab)
        if (subTab) {
            drawerTabsData.update((a) => {
                a[tab] = { ...(a[tab] || { enabled: true }), activeSubTab: subTab }
                return a
            })
        }
    }

    function handleNewProject() {
        moreOpen = false
        openNavTab("show", 0)
        if ($projects[$activeProject || ""]?.shows?.length === 0) {
            activeProject.set(null)
            projectView.set(true)
        }
        history({ id: "UPDATE", location: { page: "show", id: "project" } })
        showRecentlyUsedProjects.set(false)
    }

    $: users = getCloudUsers($cloudUsers)
    function goToUser(user: { [key: string]: any }) {
        if (user.activePage) activePage.set(user.activePage as any)
        if (user.activeProject) activeProject.set(user.activeProject)
        if (user.activeShow) {
            activeShow.set(user.activeShow)

            if (user.activeShow.type === "image" || user.activeShow.type === "video") activeEdit.set({ id: user.activeShow.id, type: "media", items: [] })
            else activeEdit.set({ type: "show", slide: 0, items: [], showId: user.activeShow.id })
        }
    }
</script>

<ListenPanel />
<EwExtrasModal />
<OpenProgrammeModal bind:open={programmeModalOpen} />
<HelpGuide showButton={false} />

{#if users.length}
    <div class="users" style="{isWindows ? 'top: 25px;' : ''}width: calc(17px + ((22px - 5px) * {users.length}));" data-title={translateText("settings.connections")}>
        {#each users as user, i}
            {@const isSameArea = $activeShow && user.activeShow?.id === $activeShow?.id}
            {@const name = user.displayName || DEFAULT_DISPLAY_NAME}

            <div class="user" class:isSameArea data-title={name} style="background-color: {user.color};transform: translateX(-{5 * i}px);" role="none" on:click={() => goToUser(user)}>
                {#if name === DEFAULT_DISPLAY_NAME}
                    <Icon id="profiles" size={1.2} white />
                {:else}
                    {name.charAt(0)}
                {/if}
            </div>
        {/each}
    </div>
{/if}

<svelte:window
    on:mousedown|capture={rememberMenuTarget}
    on:click={() => (moreOpen = false)}
    on:keydown={(e) => {
        if (e.key === "Escape") moreOpen = false
    }}
/>

<header class="top toolbar" class:drag={!isWindows}>
    <!-- LEFT: Brand + Mode Switch + Active Service Pill -->
    <div class="top-left">
        <span class="brand">
            <img class="brand-logo" src="./icon.png" alt="My Worship logo" draggable="false" />
            <span>My Worship</span>
        </span>

        <div class="mode-switch" role="group" aria-label="Workspace mode">
            <button type="button" class="mode-btn" class:active={isServiceMode} on:click={() => switchMode("service")}>Service</button>
            <button type="button" class="mode-btn" class:active={isLiveSermon} on:click={() => switchMode("live_sermon")}>Live Sermon</button>
        </div>

        <button type="button" class="service-pill" data-title="Services (projects) · Click to switch" on:click={openService}>
            <span class="save-dot" class:unsaved={!$saved} />
            <span class="name">{$projects[$activeProject || ""]?.name || "Sunday Service"}</span>
        </button>
    </div>

    <!-- CENTER: Big, unmistakable LIVE / BLACK / CLEAR / LOGO transport -->
    <div class="top-transport" role="group" aria-label="Live output transport">
        <button type="button" class="tr-btn tr-live golive" data-title="Go Live / Next Slide [Alt+L]" disabled={$outLocked} on:click={handleGoLive}>
            <span class="live-dot" />
            <span>LIVE</span>
            <kbd>Alt+L</kbd>
        </button>
        <button type="button" class="tr-btn" class:active={$blackoutActive} aria-pressed={$blackoutActive} data-title="Black screen [Alt+B / F6]" on:click={toggleBlackout}>
            <span>BLACK</span>
            <kbd>Alt+B</kbd>
        </button>
        <button type="button" class="tr-btn" class:active={canShowAgain} data-title={canShowAgain ? "Show the last verse or slide again [Alt+C]" : "Clear the verse or slide, keep the background [Alt+C]"} disabled={$outLocked || (slideCleared && !$clearedSlides)} on:click={toggleClearSlide}>
            <span>{canShowAgain ? "SHOW AGAIN" : "CLEAR"}</span>
            <kbd>Alt+C</kbd>
        </button>
        <button type="button" class="tr-btn" class:active={$failSafeActive || $logoActive} data-action="logo" data-title="Logo / Fail-safe [F8]" on:click={toggleFailSafe}>
            <span>LOGO</span>
            <kbd>F8</kbd>
        </button>
    </div>

    <!-- RIGHT: Calm utility pills + Settings + More menu -->
    <div class="top-right">
        <DownloadsButton />

        <button type="button" id="output_window_button" class="util-btn outputs-pill context #output display {$outputDisplay ? 'on' : 'off'}" class:live-on={$outputDisplay} data-title={translateText(`menu.${$outputDisplay ? (confirm ? "again_confirm" : "_title_display_stop") : "_title_display"} [Ctrl+O]`, $dictionary)} on:click={toggleOutput} disabled={disableClick}>
            <span class="dot" />
            <span>Outputs</span>
            {#if activeOutputCount > 0}<span class="pill-count">{activeOutputCount}</span>{/if}
            {#if $outputDisplay && confirm}
                <div class="click_again" transition:slide>
                    <T id="menu.again_confirm" />
                </div>
            {/if}
        </button>

        <button type="button" class="util-btn" data-action="alerts" data-title={hasUpdateBadge ? `Alerts — Update v${$updateStatus.version} available` : "Alerts"} on:click={handleAlerts}>
            <span>Alerts</span>
            {#if hasUpdateBadge}<span class="badge-dot accent" />{/if}
        </button>

        <button type="button" class="util-btn" data-title="Timers & countdowns" on:click={openTimers}>
            <span>Timers</span>
        </button>

        <button type="button" class="util-btn" data-action="ds-monitor" data-title="Screen for singers and musicians" on:click={() => activePopup.set("ds_monitor")}>Band Monitor</button>
        <button type="button" class="util-btn top-search" data-action="search" aria-label="Search songs and verses" data-title="Search songs, lyrics and verses [Ctrl+G]" on:click|stopPropagation={() => quickSearchActive.set(true)}>
            <Icon id="search" white />
            <span>Search songs, verses</span>
        </button>

        <MicButton />

        <button type="button" class="util-btn" class:active={$chatOpen} data-action="chat" data-title="Team and AI chat" on:click={openChat}>
            <span>Chat</span>
            {#if $pendingMcpSteps.length}<span class="badge-dot red" data-testid="mcp-pending-badge" title="{$pendingMcpSteps.length} pending AI confirmation(s)" />{:else if $liveQuickMessage}<span class="badge-dot red" />{:else if $unreadChatCount}<span class="badge-dot accent" />{/if}
        </button>

        <button type="button" class="util-btn" data-action="remote" data-title="Remote Settings" disabled={settingsDisabled} on:click={handleRemote}>
            {#if remoteEnabled}<span class="badge-dot live" />{/if}
            <span>Remote</span>
        </button>

        <button type="button" class="util-btn icon-only" aria-label="Settings" data-action="settings" data-title={keyTip("Settings", pageTabKey("settings", !!$special.numberKeys))} disabled={settingsDisabled} on:click={openSettings}>
            <LineIcon id="settings" />
        </button>

        <div class="more-wrap" role="none" on:click|stopPropagation>
            <button type="button" class="util-btn icon-only menus context #more_app" aria-expanded={moreOpen} data-title="More views, tools, and help" on:click={() => (moreOpen = !moreOpen)}>
                <LineIcon id="more" />
            </button>
            {#if moreOpen}
                <div class="more-menu" role="menu">
                    <button
                        type="button"
                        role="menuitem"
                        on:click={() => {
                            moreOpen = false
                            programmeModalOpen = true
                        }}>Open programme</button
                    >
                    <button
                        type="button"
                        role="menuitem"
                        data-action="listen"
                        on:click={() => {
                            moreOpen = false
                            toggleListenPanel()
                        }}>Listen (Verse detection){$listenStore.panelOpen ? " · Open" : ""}</button
                    >
                    <button
                        type="button"
                        role="menuitem"
                        data-autopilot
                        on:click={() => {
                            moreOpen = false
                            autopilotPanelOpen.update((a) => !a)
                        }}>{autopilotLabel($autopilotMode, $speechModel.ready)}</button
                    >
                    <div class="sep" />
                    <button type="button" role="menuitem" on:click={handleSave}>{$saved ? "Saved" : "Save"} <span class="hint-k">Ctrl+S</span></button>
                    <button
                        type="button"
                        role="menuitem"
                        on:click={() => {
                            moreOpen = false
                            outLocked.set(!$outLocked)
                        }}>{$outLocked ? "Unlock outputs" : "Lock outputs"} <span class="hint-k">Ctrl+L</span></button
                    >
                    <button
                        type="button"
                        role="menuitem"
                        on:click={() => {
                            moreOpen = false
                            undo()
                        }}>Undo <span class="hint-k">Ctrl+Z</span></button
                    >
                    <button
                        type="button"
                        role="menuitem"
                        on:click={() => {
                            moreOpen = false
                            redo()
                        }}>Redo <span class="hint-k">Ctrl+Y</span></button
                    >
                    <div class="sep" />
                    <button
                        type="button"
                        role="menuitem"
                        on:click={() => {
                            moreOpen = false
                            activePage.set("stage")
                        }}>Stage layouts</button
                    >
                    <button
                        type="button"
                        role="menuitem"
                        on:click={() => {
                            moreOpen = false
                            activePage.set("edit")
                        }}>Edit slide</button
                    >
                    <button
                        type="button"
                        role="menuitem"
                        on:click={() => {
                            moreOpen = false
                            activePage.set("draw")
                        }}>Draw</button
                    >
                    <button type="button" role="menuitem" on:click={() => openLibraryTab("calendar")}>Calendar</button>
                    <button type="button" role="menuitem" on:click={() => openLibraryTab("audio")}>Audio</button>
                    <button
                        type="button"
                        role="menuitem"
                        on:click={() => {
                            moreOpen = false
                            activePopup.set("reports")
                        }}>Reports</button
                    >
                    <button
                        type="button"
                        role="menuitem"
                        on:click={() => {
                            moreOpen = false
                            activePopup.set("views")
                        }}>Views</button
                    >
                    <div class="sep" />
                    <button type="button" role="menuitem" data-action="newProject" on:click={handleNewProject}>New project</button>
                    <button
                        type="button"
                        role="menuitem"
                        on:click={() => {
                            moreOpen = false
                            activePopup.set("import")
                        }}>Open / Import</button
                    >
                    <button
                        type="button"
                        role="menuitem"
                        on:click={() => {
                            moreOpen = false
                            quickSearchActive.set(true)
                        }}>Quick Search <span class="hint-k">Ctrl+G</span></button
                    >
                    <button
                        type="button"
                        role="menuitem"
                        on:click={() => {
                            moreOpen = false
                            special.update((a) => ({ ...a, programmeWindow: { ...a.programmeWindow, open: !a.programmeWindow?.open } }))
                        }}>Programme window</button
                    >
                    <div class="sep" />
                    <button
                        type="button"
                        role="menuitem"
                        on:click={() => {
                            moreOpen = false
                            helpGuideOpen.set(true)
                        }}>Help &amp; How-To Guide</button
                    >
                    <button
                        type="button"
                        role="menuitem"
                        on:click={() => {
                            moreOpen = false
                            firstRunGuideOpen.set(true)
                        }}>1-Min Quick Guide</button
                    >
                </div>
            {/if}
        </div>
    </div>
</header>

<style>
    .top.toolbar {
        position: relative;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        z-index: 30;
        min-height: 54px;
        height: 54px;
        padding: 0 14px;
        background: rgba(18, 22, 32, 0.94);
        border-bottom: 1px solid var(--line, rgba(255, 255, 255, 0.075));
        user-select: none;
        font-size: 12.5px;
    }

    .top.drag {
        -webkit-app-region: drag;
    }
    .top :global(button),
    .top :global(a) {
        -webkit-app-region: no-drag;
    }

    .top-left,
    .top-transport,
    .top-right {
        display: flex;
        align-items: center;
        gap: 7px;
        flex-shrink: 0;
    }

    .brand {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        font-weight: 600;
        font-size: 13.5px;
        letter-spacing: -0.02em;
        color: var(--text, #f1f5f9);
        white-space: nowrap;
        padding-right: 2px;
    }
    .brand-logo {
        width: 28px;
        height: 28px;
        object-fit: contain;
        flex-shrink: 0;
        display: block;
    }

    .mode-switch {
        display: inline-flex;
        align-items: center;
        background: var(--bg-base, #0b0e14);
        border: 1px solid var(--line, rgba(255, 255, 255, 0.075));
        border-radius: 8px;
        padding: 2px;
        gap: 2px;
    }
    .mode-btn {
        height: 26px;
        padding: 0 10px;
        border-radius: 6px;
        border: none;
        background: transparent;
        color: var(--text-muted, #94a3b8);
        font: inherit;
        font-size: 12px;
        font-weight: 500;
        cursor: pointer;
        white-space: nowrap;
    }
    .mode-btn:hover {
        color: var(--text, #f1f5f9);
    }
    .mode-btn.active {
        background: var(--bg-elevated, #181d2a);
        color: var(--text, #f1f5f9);
        box-shadow:
            0 1px 2px rgba(0, 0, 0, 0.4),
            inset 0 1px 0 rgba(255, 255, 255, 0.06);
    }

    .service-pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        height: 30px;
        padding: 0 10px;
        border-radius: 7px;
        border: 1px solid var(--line, rgba(255, 255, 255, 0.075));
        background: var(--bg-elevated, #181d2a);
        color: var(--text, #f1f5f9);
        font: inherit;
        font-size: 12px;
        font-weight: 500;
        cursor: pointer;
        white-space: nowrap;
    }
    .service-pill:hover {
        border-color: var(--line-strong, rgba(255, 255, 255, 0.14));
    }
    .service-pill .name {
        max-width: 125px;
        overflow: hidden;
        text-overflow: ellipsis;
    }
    .save-dot {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: #10b981;
        flex-shrink: 0;
    }
    .save-dot.unsaved {
        background: #f59e0b;
    }

    /* BIG TOP-CENTER TRANSPORT */
    .tr-btn {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        height: 36px;
        padding: 0 14px;
        border-radius: 9px;
        border: 1px solid var(--line-strong, rgba(255, 255, 255, 0.14));
        background: var(--bg-elevated, #181d2a);
        color: var(--text, #f1f5f9);
        font: inherit;
        font-size: 12.5px;
        font-weight: 700;
        letter-spacing: 0.02em;
        cursor: pointer;
        white-space: nowrap;
    }
    .tr-btn:hover:not(:disabled) {
        background: var(--bg-hover, #202738);
        border-color: rgba(255, 255, 255, 0.24);
    }
    .tr-btn:disabled {
        opacity: 0.42;
        cursor: default;
    }
    .tr-btn.active {
        border-color: var(--secondary, #2dd4bf);
        background: rgba(45, 212, 191, 0.16);
        color: #5eead4;
    }
    .tr-btn kbd {
        font-family: inherit;
        font-size: 10.5px;
        font-weight: 600;
        padding: 1px 5px;
        border-radius: 4px;
        background: rgba(255, 255, 255, 0.08);
        color: var(--text-muted, #94a3b8);
    }
    /* narrow laptops: the tooltips still name the keys, and the menu button stays on screen */
    @media (max-width: 1500px) {
        .tr-btn kbd,
        .top-search span {
            display: none;
        }
        /* the download icon takes the room of the wordmark; the logo stays */
        :global(.top.toolbar:has(.downloads) .brand span) {
            display: none;
        }
    }
    .tr-live {
        background: linear-gradient(180deg, #14c98d 0%, #10b981 100%);
        border-color: #10b981;
        color: #042f2e;
        padding: 0 18px;
        box-shadow: 0 2px 14px rgba(16, 185, 129, 0.3);
    }
    .tr-live:hover:not(:disabled) {
        background: linear-gradient(180deg, #22d397 0%, #10b981 100%);
        border-color: #34d399;
    }
    .tr-live .live-dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: #042f2e;
    }
    .tr-live kbd {
        background: rgba(4, 47, 46, 0.18);
        color: #042f2e;
    }

    /* RIGHT UTILITY PILLS */
    .util-btn {
        position: relative;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        height: 30px;
        padding: 0 9px;
        border-radius: 7px;
        border: 1px solid transparent;
        background: transparent;
        color: var(--text-muted, #94a3b8);
        font: inherit;
        font-size: 12px;
        font-weight: 500;
        cursor: pointer;
        white-space: nowrap;
    }
    .util-btn:hover:not(:disabled) {
        color: var(--text, #f1f5f9);
        background: var(--bg-elevated, #181d2a);
    }
    .util-btn.active {
        color: #5eead4;
        background: rgba(45, 212, 191, 0.14);
        border-color: rgba(45, 212, 191, 0.35);
    }
    .util-btn.icon-only {
        width: 30px;
        padding: 0;
        justify-content: center;
        border-color: var(--line, rgba(255, 255, 255, 0.075));
        background: var(--bg-elevated, #181d2a);
    }
    .outputs-pill {
        border-color: var(--line, rgba(255, 255, 255, 0.075));
        background: var(--bg-elevated, #181d2a);
        color: var(--text, #f1f5f9);
    }
    .outputs-pill .dot {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: var(--text-subtle, #64748b);
    }
    .outputs-pill.live-on {
        border-color: rgba(16, 185, 129, 0.45);
        background: rgba(16, 185, 129, 0.14);
        color: #6ee7b7;
    }
    .outputs-pill.live-on .dot {
        background: #10b981;
    }
    .pill-count {
        font-size: 10.5px;
        font-weight: 700;
        padding: 0 5px;
        border-radius: 99px;
        background: rgba(45, 212, 191, 0.18);
        color: #2dd4bf;
        font-variant-numeric: tabular-nums;
    }

    .badge-dot {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        flex-shrink: 0;
    }
    .badge-dot.live {
        background: #10b981;
    }
    .badge-dot.accent {
        background: #2dd4bf;
    }
    .badge-dot.red {
        background: #f43f5e;
    }

    .more-wrap {
        position: relative;
    }
    .more-menu {
        position: absolute;
        top: calc(100% + 6px);
        right: 0;
        min-width: 230px;
        max-height: 75vh;
        overflow-y: auto;
        background: var(--bg-panel, #121620);
        border: 1px solid var(--line-strong, rgba(255, 255, 255, 0.14));
        border-radius: 10px;
        padding: 6px;
        box-shadow: 0 16px 40px rgba(0, 0, 0, 0.65);
        display: flex;
        flex-direction: column;
        gap: 2px;
        z-index: 80;
    }
    .more-menu button {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 7px 10px;
        border: none;
        border-radius: 6px;
        background: transparent;
        color: var(--text, #f1f5f9);
        font: inherit;
        font-size: 12.5px;
        text-align: left;
        cursor: pointer;
    }
    .more-menu button:hover {
        background: var(--bg-hover, #202738);
    }
    .more-menu .sep {
        height: 1px;
        background: var(--line, rgba(255, 255, 255, 0.075));
        margin: 4px 2px;
    }
    .hint-k {
        font-size: 11px;
        color: var(--text-subtle, #64748b);
    }

    .click_again {
        position: absolute;
        top: calc(100% + 4px);
        left: 0;
        padding: 4px 8px;
        border-radius: 4px;
        background: var(--bg-base, #0b0e14);
        border: 1px solid var(--secondary, #2dd4bf);
        font-size: 11px;
        z-index: 60;
    }

    .users {
        position: absolute;
        right: 12px;
        top: 56px;
        display: flex;
        z-index: 40;
    }
    .user {
        width: 22px;
        height: 22px;
        border-radius: 50%;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 11px;
        font-weight: 700;
        color: #fff;
        cursor: pointer;
    }

    @media (max-width: 1420px) {
        .top.toolbar {
            padding: 0 10px;
            gap: 6px;
        }
        .tr-btn {
            padding: 0 10px;
            height: 34px;
            font-size: 12px;
        }
        .tr-live {
            padding: 0 13px;
        }
        .util-btn {
            padding: 0 7px;
        }
        .service-pill .name {
            max-width: 96px;
        }
    }
</style>
