<script lang="ts">
    import { ACTIONS } from "../../utils/keymap"
    import { keyTip } from "../../utils/keytips"
    import { menuTarget, openMenuFor, rememberMenuTarget } from "../../utils/buttonMenu"
    import { newToast } from "../../utils/common"
    import { slide } from "svelte/transition"
    import { hasAlertsUpdate } from "../../../electron/updateLogic"
    import { activeEdit, activePage, activePopup, activeProfile, activeProject, activeShow, cloudUsers, dictionary, disabledServers, outLocked, outputCache, outputDisplay, outputs, profiles, projects, projectView, quickSearchActive, saved, settingsTab, showRecentlyUsedProjects, shows } from "../../stores"
    import { listenUpdateStatus, updateStatus } from "../../utils/updateStatus"
    import { getCloudUsers } from "../../utils/cloudSync"
    import { translateText } from "../../utils/language"
    import { save } from "../../utils/save"
    import { DEFAULT_DISPLAY_NAME } from "../../utils/SocketHelper"
    import { settingsTabs } from "../../values/tabs"
    import { history } from "../helpers/history"
    import Icon from "../helpers/Icon.svelte"
    import { isOutCleared, toggleOutputs } from "../helpers/output"
    import { OutputHelper } from "../helpers/OutputHelper"
    import { startShow } from "../helpers/showActions"
    import T from "../helpers/T.svelte"
    import { chatOpen, liveQuickMessage, toggleChat, unreadChatCount } from "../chat/chat"
    import { blackoutActive, failSafeActive, toggleBlackout, toggleFailSafe } from "../output/failSafe"
    import { autopilotMode, autopilotPanelOpen } from "../drawer/bible/autopilot"
    import { clearBackground, clearOverlays, clearSlide, restoreOutput } from "../output/clear"
    import ListenPanel from "../drawer/bible/ListenPanel.svelte"
    import { listenStore, toggleListenPanel } from "../drawer/bible/listenStore"
    import EwExtrasModal from "./popups/EwExtrasModal.svelte"

    export let isWindows = false

    $: profile = $profiles[$activeProfile || ""]
    $: settingsDisabled = Object.keys(profile?.access.settings || {}).length >= settingsTabs.length
    $: physicalOutputWindows = Object.values($outputs).filter((a) => a.enabled && !a.invisible)
    $: remoteEnabled = $disabledServers?.remote !== true

    $: allCleared = isOutCleared(null, $outputs)
    $: slideCleared = isOutCleared("slide", $outputs)
    $: overlaysCleared = isOutCleared("overlays", $outputs, true)

    let logoActive = false
    let confirm = false
    let disableClick = false
    let cancelConfirmTimeout: NodeJS.Timeout | null = null

    listenUpdateStatus()
    $: hasUpdateBadge = hasAlertsUpdate($updateStatus)

    function toggleOutput(e: any) {
        if (cancelConfirmTimeout) clearTimeout(cancelConfirmTimeout)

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
        settingsTab.set("display_settings")
        activePage.set("settings")
    }

    function handleNew() {
        activePage.set("show")
        if ($projects[$activeProject || ""]?.shows?.length === 0) {
            activeProject.set(null)
            projectView.set(true)
        }
        history({ id: "UPDATE", location: { page: "show", id: "project" } })
        showRecentlyUsedProjects.set(false)
    }

    function handleOpen() {
        activePopup.set("import")
    }

    function handleSave() {
        save()
    }

    function handleWeb() {
        quickSearchActive.set(true)
    }

    function handleOptions(button: Element) {
        const target = menuTarget()
        if (target) openMenuFor(target, button)
        else newToast("Click a show, slide or other item first, then press Options.")
    }

    function handleRemote() {
        if (settingsDisabled) return
        settingsTab.set("connection")
        activePage.set("settings")
    }

    function handleGoLive() {
        if ($outLocked) return
        if ($activeShow?.id && ($activeShow.type || "show") === "show" && allCleared) {
            startShow($activeShow.id)
            return
        }
        OutputHelper.advanceOutputs("next")
    }

    function handleAlerts() {
        activePopup.set("alert")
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

    function handleClear() {
        if ($outLocked) return
        clearSlide()
        if (!overlaysCleared) clearOverlays()
    }

    $: noPhysicalOutputWindows = (!$outputDisplay && !physicalOutputWindows.length) || disableClick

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

<svelte:window on:mousedown|capture={rememberMenuTarget} />

<div class="top toolbar" class:drag={!isWindows}>
    <!-- LEFT GROUP: New, Open, Save, Web | Remote -->
    <div class="group left">
        <button class="tb-btn" data-action="newProject" data-title="New Project" on:click={handleNew}>
            <span class="tb-icon" aria-hidden="true">
                <svg viewBox="0 0 28 28" width="24" height="24">
                    <path d="M7 4h10l5 5v15a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z" fill="#e8eaed" stroke="#5f6368" stroke-width="1.2" />
                    <path d="M17 4v5h5" fill="#cbd0d6" stroke="#5f6368" stroke-width="1.2" />
                    <circle cx="20.5" cy="20.5" r="5" fill="#34a853" />
                    <path d="M20.5 17.8v5.4M17.8 20.5h5.4" stroke="#fff" stroke-width="1.8" stroke-linecap="round" />
                </svg>
            </span>
            <span class="tb-label">New</span>
        </button>

        <button class="tb-btn" data-title={keyTip("Open / Import", ACTIONS.import.def)} on:click={handleOpen}>
            <span class="tb-icon" aria-hidden="true">
                <svg viewBox="0 0 28 28" width="24" height="24">
                    <path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h5.2l2 2.2H22a1.5 1.5 0 0 1 1.5 1.5v1.8H6.5L4 19.5z" fill="#8ab4f8" stroke="#4285f4" stroke-width="1" />
                    <path d="M4 21l2.8-8.5h17.8L21.8 21a1.2 1.2 0 0 1-1.2.9H5.2A1.2 1.2 0 0 1 4 21z" fill="#d2e3fc" stroke="#4285f4" stroke-width="1.1" />
                </svg>
            </span>
            <span class="tb-label">Open</span>
        </button>

        <button class="tb-btn" class:unsaved-btn={!$saved} data-title="Save [Ctrl+S]" on:click={handleSave}>
            <span class="tb-icon" aria-hidden="true">
                <svg viewBox="0 0 28 28" width="24" height="24">
                    <rect x="4" y="4" width="20" height="20" rx="2.5" fill="#6d737a" stroke="#3c4043" stroke-width="1.2" />
                    <rect x="8" y="4" width="11" height="7" fill="#e8eaed" />
                    <rect x="15" y="5.5" width="2.2" height="4" fill="#3c4043" />
                    <rect x="7" y="14" width="14" height="8" rx="1" fill="#f1f3f4" />
                </svg>
                {#if !$saved}
                    <span class="badge-dot red" />
                {/if}
            </span>
            <span class="tb-label">Save</span>
        </button>

        <button class="tb-btn" data-title={keyTip("Web / Quick Search", ACTIONS.quickSearch.def)} on:click={handleWeb}>
            <span class="tb-icon" aria-hidden="true">
                <svg viewBox="0 0 28 28" width="24" height="24">
                    <circle cx="14" cy="14" r="10" fill="#2b7a5b" stroke="#81c995" stroke-width="1.2" />
                    <ellipse cx="14" cy="14" rx="4.5" ry="9.5" fill="none" stroke="#c8e6c9" stroke-width="1.2" />
                    <path d="M4.5 14h19M6.2 9.2h15.6M6.2 18.8h15.6" fill="none" stroke="#c8e6c9" stroke-width="1.1" />
                </svg>
            </span>
            <span class="tb-label">Web</span>
        </button>

        <div class="tb-divider" />

        <button class="tb-btn" data-action="remote" data-title="Remote Settings" disabled={settingsDisabled} on:click={handleRemote}>
            <span class="tb-icon" aria-hidden="true">
                <svg viewBox="0 0 28 28" width="24" height="24">
                    <path d="M7.5 18.5a8.5 8.5 0 0 1 0-10M20.5 8.5a8.5 8.5 0 0 1 0 10" fill="none" stroke={remoteEnabled ? "#81c995" : "#9aa0a6"} stroke-width="1.6" stroke-linecap="round" />
                    <path d="M10.5 16a4.5 4.5 0 0 1 0-5M17.5 11a4.5 4.5 0 0 1 0 5" fill="none" stroke={remoteEnabled ? "#81c995" : "#9aa0a6"} stroke-width="1.5" stroke-linecap="round" />
                    <circle cx="14" cy="13.5" r="2.2" fill={remoteEnabled ? "#34a853" : "#ea4335"} />
                    <path d="M14 15.7v6.3M11 22h6" stroke="#bdc1c6" stroke-width="1.6" stroke-linecap="round" />
                </svg>
            </span>
            <span class="tb-label">Remote</span>
        </button>
        <button class="tb-btn" data-title="Preacher and Operator views for phone or tablet" on:click={() => activePopup.set("views")}>
            <span class="tb-icon" aria-hidden="true">
                <svg viewBox="0 0 28 28" width="24" height="24">
                    <rect x="3" y="5" width="15" height="19" rx="2" fill="#3a6ea5" stroke="#e8eaed" stroke-width="1.3" />
                    <rect x="16" y="10" width="9" height="14" rx="1.5" fill="#2b7a5b" stroke="#e8eaed" stroke-width="1.3" />
                </svg>
            </span>
            <span class="tb-label">Views</span>
        </button>

        <div class="tb-divider" />

        <!-- class "menus": pressing these keeps the current selection -->
        <button class="tb-btn menus" data-title="Options for the item you clicked last (same as right-click)" on:click|stopPropagation={(e) => handleOptions(e.currentTarget)}>
            <span class="tb-icon" aria-hidden="true">
                <svg viewBox="0 0 28 28" width="24" height="24">
                    <path d="M6 8h16M6 14h16M6 20h10" stroke="#e8eaed" stroke-width="2.2" stroke-linecap="round" />
                </svg>
            </span>
            <span class="tb-label">Options</span>
        </button>
        <button class="tb-btn menus context #more_app" data-title="More: import, export, history, help and view" on:click|stopPropagation={(e) => openMenuFor(e.currentTarget, e.currentTarget)}>
            <span class="tb-icon" aria-hidden="true">
                <svg viewBox="0 0 28 28" width="24" height="24">
                    <circle cx="6" cy="14" r="2.6" fill="#e8eaed" /><circle cx="14" cy="14" r="2.6" fill="#e8eaed" /><circle cx="22" cy="14" r="2.6" fill="#e8eaed" />
                </svg>
            </span>
            <span class="tb-label">More</span>
        </button>
        <button class="tb-btn" class:active={$listenStore.panelOpen} data-action="listen" data-title="Listen (Bible verse detection)" on:click={() => toggleListenPanel()}>
            <span class="tb-icon" aria-hidden="true">
                <svg viewBox="0 0 28 28" width="24" height="24">
                    <rect x="10.5" y="4" width="7" height="12" rx="3.5" fill={$listenStore.panelOpen ? "#22c55e" : "#bdc1c6"} />
                    <path d="M7.5 13a6.5 6.5 0 0 0 13 0M14 19.5V24M10 24h8" fill="none" stroke={$listenStore.panelOpen ? "#86efac" : "#9aa0a6"} stroke-width="1.6" stroke-linecap="round" />
                </svg>
            </span>
            <span class="tb-label">Listen</span>
        </button>
    </div>

    <!-- CENTER DRAG SPACE (keeps toolbar clean like EW 8) -->
    <div class="spacer" />

    <!-- RIGHT GROUP: Go Live, Alerts | Logo, Black, Clear | Live -->
    <div class="group right">
        <button class="tb-btn" data-title={keyTip("Go Live / Next Slide", ACTIONS.goLive.def)} disabled={$outLocked} on:click={handleGoLive}>
            <span class="tb-icon" aria-hidden="true">
                <svg viewBox="0 0 28 28" width="24" height="24">
                    <rect x="3" y="5" width="22" height="17" rx="3" fill="#46a049" stroke="#2e7d32" stroke-width="1.2" />
                    <path d="M8 13.5h9.5M14.5 9.5l4.2 4-4.2 4" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
                </svg>
            </span>
            <span class="tb-label">Go Live</span>
        </button>

        <button class="tb-btn" data-action="alerts" data-title={hasUpdateBadge ? `Alerts — Update v${$updateStatus.version} available` : "Alerts"} on:click={handleAlerts}>
            <span class="tb-icon" aria-hidden="true">
                <svg viewBox="0 0 28 28" width="24" height="24">
                    <rect x="3" y="5" width="22" height="17" rx="3" fill="#2c7be5" stroke="#1a56b0" stroke-width="1.2" />
                    <path d="M14 8.5a4 4 0 0 0-4 4v3l-1.5 2h11L18 15.5v-3a4 4 0 0 0-4-4z" fill="#e8f1ff" />
                    <circle cx="14" cy="19.2" r="1.4" fill="#e8f1ff" />
                </svg>
                {#if hasUpdateBadge}<span class="badge-dot accent" />{/if}
            </span>
            <span class="tb-label">Alerts</span>
        </button>

        <div class="tb-divider" />

        <button class="tb-btn" class:active={logoActive} data-action="logo" data-title="Logo" disabled={$outLocked} on:click={handleLogo}>
            <span class="tb-icon" aria-hidden="true">
                <svg viewBox="0 0 28 28" width="24" height="24">
                    <rect x="3" y="5" width="22" height="17" rx="2" fill="#3a6ea5" stroke="#e8eaed" stroke-width="1.3" />
                    <path d="M4 19l6-6 4.5 4.5L19 13l5 6v2H4z" fill="#d2e3fc" />
                    <circle cx="9" cy="10" r="1.7" fill="#fff" />
                </svg>
            </span>
            <span class="tb-label">Logo</span>
        </button>

        <button class="tb-btn" class:active={$blackoutActive} data-title="Black screens, press again to restore [F6]" aria-pressed={$blackoutActive} on:click={toggleBlackout}>
            <span class="tb-icon" aria-hidden="true">
                <svg viewBox="0 0 28 28" width="24" height="24">
                    <rect x="3" y="5" width="22" height="17" rx="2" fill="#18191b" stroke="#e8eaed" stroke-width="1.3" />
                    <path d="M4 6h20L4 21z" fill="#3c4043" opacity="0.55" />
                </svg>
            </span>
            <span class="tb-label">Black</span>
        </button>

        <button class="tb-btn" class:active={slideCleared && overlaysCleared && !allCleared} data-title="Clear Slide [F2]" disabled={$outLocked || (slideCleared && overlaysCleared)} on:click={handleClear}>
            <span class="tb-icon" aria-hidden="true">
                <svg viewBox="0 0 28 28" width="24" height="24">
                    <rect x="3" y="5" width="22" height="17" rx="2" fill="#5f6368" stroke="#e8eaed" stroke-width="1.3" />
                    <path d="M6 19L22 8" stroke="#e8eaed" stroke-width="1.8" stroke-linecap="round" />
                </svg>
            </span>
            <span class="tb-label">Clear</span>
        </button>

        <button class="tb-btn" class:active={$failSafeActive} data-title="Fail-safe logo [F8]" on:click={toggleFailSafe}>
            <span class="tb-icon" aria-hidden="true">
                <svg viewBox="0 0 28 28" width="24" height="24">
                    <path d="M14 3L5 6.5v6.5c0 5.2 3.6 9.6 9 11 5.4-1.4 9-5.8 9-11V6.5z" fill="#3a6ea5" stroke="#e8eaed" stroke-width="1.3" />
                    <path d="M10 14l3 3 5-6" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
                </svg>
            </span>
            <span class="tb-label">Fail-safe</span>
        </button>

        <button class="tb-btn ap {$autopilotMode}" data-autopilot data-title="Autopilot: {$autopilotMode} [F9 = off]" on:click={() => autopilotPanelOpen.update((a) => !a)}>
            <span class="tb-icon" aria-hidden="true">
                <svg viewBox="0 0 28 28" width="24" height="24">
                    <path d="M14 3l3 7 7 .8-5.3 4.8 1.6 7.2L14 19l-6.3 3.8 1.6-7.2L4 10.8 11 10z" fill="currentColor" stroke="#e8eaed" stroke-width="1.2" />
                </svg>
            </span>
            <span class="tb-label">Autopilot {$autopilotMode === "auto" ? "ON" : $autopilotMode === "suggest" ? "SUGGEST" : "off"}</span>
        </button>

        <button class="tb-btn" class:active={$chatOpen} data-action="chat" data-title="Chat and stage messages" on:click={toggleChat}>
            <span class="tb-icon" aria-hidden="true">
                <svg viewBox="0 0 28 28" width="24" height="24">
                    <path d="M5 6h18a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H12l-5 4v-4H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z" fill="#3a6ea5" stroke="#e8eaed" stroke-width="1.3" />
                    <path d="M8 11h12M8 15h8" stroke="#fff" stroke-width="1.6" stroke-linecap="round" />
                </svg>
                {#if $liveQuickMessage}<span class="badge-dot red" />{:else if $unreadChatCount}<span class="badge-dot accent" />{/if}
            </span>
            <span class="tb-label">Chat</span>
        </button>

        <div class="tb-divider" />

        <button
            id="output_window_button"
            class="tb-btn live-btn context #output display {$outputDisplay ? 'on' : 'off'}"
            class:live-on={$outputDisplay}
            data-title={translateText(`menu.${$outputDisplay ? (confirm ? "again_confirm" : "_title_display_stop") : "_title_display"} [Ctrl+O]`, $dictionary)}
            on:click={toggleOutput}
            disabled={noPhysicalOutputWindows}
        >
            <span class="tb-icon" aria-hidden="true">
                <svg viewBox="0 0 28 28" width="24" height="24">
                    <rect x="3" y="5" width="4.4" height="17" fill="#d93025" />
                    <rect x="7.4" y="5" width="4.4" height="17" fill="#f9ab00" />
                    <rect x="11.8" y="5" width="4.4" height="17" fill="#188038" />
                    <rect x="16.2" y="5" width="4.4" height="17" fill="#1a73e8" />
                    <rect x="20.6" y="5" width="4.4" height="17" fill="#9334e6" />
                    <rect x="3" y="5" width="22" height="17" rx="2" fill="none" stroke={$outputDisplay ? "#ff5252" : "#e8eaed"} stroke-width={$outputDisplay ? "2" : "1.3"} />
                </svg>
            </span>
            <span class="tb-label">Live</span>

            {#if $outputDisplay && confirm}
                <div class="click_again" transition:slide>
                    <T id="menu.again_confirm" />
                </div>
            {/if}
        </button>

        {#if !$outputDisplay && !physicalOutputWindows.length}
            <div data-title={translateText("No 'physical' outputs available!")} class="output-hitbox" role="none" on:click={openOutputSettings} />
        {/if}
    </div>
</div>

<style>
    .top.toolbar {
        position: relative;
        display: flex;
        align-items: center;
        justify-content: space-between;
        z-index: 30;
        min-height: 54px;
        height: 54px;
        padding: 0 8px;
        background: linear-gradient(180deg, var(--line) 0%, var(--primary-lighter) 100%);
        border-bottom: 1px solid var(--primary-darkest);
        box-shadow: 0 1px 4px rgb(0 0 0 / 0.45);
        user-select: none;
    }

    .top.drag {
        -webkit-app-region: drag;
    }

    .top.drag :global(button) {
        -webkit-app-region: no-drag;
    }

    .group {
        display: flex;
        align-items: center;
        gap: 2px;
        height: 100%;
    }

    .spacer {
        flex: 1;
        height: 100%;
    }

    .tb-btn {
        position: relative;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 2px;
        min-width: 48px;
        height: 46px;
        padding: 4px 7px;
        border: 1px solid transparent;
        border-radius: 4px;
        background: transparent;
        color: #e4e6e8;
        cursor: pointer;
        transition: background-color 0.12s ease, border-color 0.12s ease;
    }

    .tb-btn:hover:not(:disabled) {
        background-color: rgb(255 255 255 / 0.1);
        border-color: rgb(255 255 255 / 0.12);
    }

    .tb-btn:active:not(:disabled) {
        background-color: rgb(0 0 0 / 0.22);
    }

    .tb-btn.active {
        background-color: rgb(255 255 255 / 0.16);
        border-color: #7b93c9;
    }

    .tb-btn.ap {
        color: #9aa0a6;
    }
    .tb-btn.ap.auto {
        color: #34a853;
        border-color: #34a853;
        background-color: rgb(52 168 83 / 0.2);
        font-weight: 700;
    }
    .tb-btn.ap.suggest {
        color: #fbbc04;
        border-color: #fbbc04;
        background-color: rgb(251 188 4 / 0.18);
        font-weight: 700;
    }

    .tb-btn.live-on {
        background-color: rgb(217 48 37 / 0.35);
        border-color: #ea4335;
    }

    .tb-btn:disabled {
        opacity: 0.42;
        cursor: default;
    }

    .tb-icon {
        position: relative;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 24px;
        height: 24px;
    }

    .tb-label {
        font-size: 10.5px;
        line-height: 1.1;
        font-weight: 500;
        letter-spacing: 0.01em;
        white-space: nowrap;
        color: #e4e6e8;
    }

    .tb-divider {
        width: 1px;
        height: 30px;
        margin: 0 5px;
        background: linear-gradient(180deg, transparent, rgb(255 255 255 / 0.18), transparent);
    }

    .badge-dot {
        position: absolute;
        top: -2px;
        right: -3px;
        width: 7px;
        height: 7px;
        border-radius: 50%;
    }

    .badge-dot.red {
        background-color: #ea4335;
        box-shadow: 0 0 0 1px var(--primary-darkest);
    }

    .badge-dot.accent {
        background-color: var(--secondary);
        box-shadow: 0 0 0 1px var(--primary-darkest);
    }

    .output-hitbox {
        position: absolute;
        top: 0;
        inset-inline-end: 8px;
        height: 100%;
        width: 52px;
        cursor: pointer;
    }

    .click_again {
        position: absolute;
        bottom: 0;
        inset-inline-end: 0;
        transform: translateY(100%);

        font-size: 11px;
        padding: 4px 10px;
        font-weight: normal;
        background-color: #202124;
        color: #e4e6e8;

        border: 1px solid #ea4335;
        border-top: none;
        border-radius: 0 0 4px 4px;
        white-space: nowrap;
    }

    /* USERS */

    .users {
        position: absolute;
        top: 0;
        left: 0;
        height: calc(40px - 4px);
        display: flex;
        align-items: center;
        margin: 2px 0;
        padding: 0 5px;
        background-color: var(--primary-darker);
        border: 1px solid var(--primary-lighter);
        border-left: none;
        border-top-right-radius: 5px;
        border-bottom-right-radius: 5px;
        z-index: 31;
    }

    .user {
        width: 22px;
        min-width: 22px;
        height: 22px;
        background-color: var(--secondary);
        color: var(--textInvert);
        border: 1px solid var(--primary-lighter);
        border-radius: 50%;
        font-size: 0.8em;
        font-weight: bold;
        display: flex;
        align-items: center;
        justify-content: center;
    }

    .user:hover {
        filter: brightness(0.9);
    }

    .user.isSameArea {
        box-shadow: 0 0 0 2px var(--secondary);
    }
</style>
