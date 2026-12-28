<script lang="ts">
    import { checkSpeechModel, speechModel } from "../drawer/bible/speechModel"
    import { autopilotLabel } from "../drawer/bible/autopilotLabel"
    import { onMount } from "svelte"
    onMount(() => void checkSpeechModel())
    import { openMenuFor, rememberMenuTarget } from "../../utils/buttonMenu"
    import { slide } from "svelte/transition"
    import { hasAlertsUpdate } from "../../../electron/updateLogic"
    import { activeEdit, activePage, activePopup, activeProfile, activeProject, activeShow, cloudUsers, dictionary, disabledServers, mainView, outLocked, outputDisplay, outputs, profiles, projects, projectView, saved, settingsTab, special } from "../../stores"
    import { keyTip, pageTabKey } from "../../utils/keytips"
    import { listenUpdateStatus, updateStatus } from "../../utils/updateStatus"
    import { getCloudUsers } from "../../utils/cloudSync"
    import { translateText } from "../../utils/language"
    import { save } from "../../utils/save"
    import { DEFAULT_DISPLAY_NAME } from "../../utils/SocketHelper"
    import { settingsTabs } from "../../values/tabs"
    import { redo, undo } from "../helpers/history"
    import Icon from "../helpers/Icon.svelte"
    import { toggleOutputs } from "../helpers/output"
    import T from "../helpers/T.svelte"
    import { chatOpen, liveQuickMessage, toggleChat, unreadChatCount } from "../chat/chat"
    import { autopilotMode, autopilotPanelOpen } from "../drawer/bible/autopilot"
    import ListenPanel from "../drawer/bible/ListenPanel.svelte"
    import { listenStore, toggleListenPanel } from "../drawer/bible/listenStore"
    import OpenProgrammeModal from "../show/OpenProgrammeModal.svelte"
    import EwExtrasModal from "./popups/EwExtrasModal.svelte"
    import HelpGuide from "./HelpGuide.svelte"
    import LineIcon from "./LineIcon.svelte"
    import { openNavTab } from "../../utils/nav"
    import { reportFailure } from "../../ai/failureStore"

    export let isWindows = false

    let programmeModalOpen = false
    $: profile = $profiles[$activeProfile || ""]
    $: settingsDisabled = Object.keys(profile?.access.settings || {}).length >= settingsTabs.length
    $: physicalOutputWindows = Object.values($outputs).filter((a) => a.enabled && !a.invisible)
    $: remoteEnabled = $disabledServers?.remote !== true

    let confirm = false
    let disableClick = false
    let cancelConfirmTimeout: NodeJS.Timeout | null = null

    listenUpdateStatus()
    $: hasUpdateBadge = hasAlertsUpdate($updateStatus)

    function toggleOutput(e: any) {
        if (cancelConfirmTimeout) clearTimeout(cancelConfirmTimeout)

        // When no physical output is connected, clicking opens Display / Outputs settings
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
        save()
    }

    function handleRemote() {
        if (settingsDisabled) return
        settingsTab.set("connection")
        activePage.set("settings")
    }

    function openService() {
        openNavTab("show", 0)
        activeProject.set(null)
        projectView.set(true)
    }

    $: isLiveSermon = $activePage === "show" && $mainView === "live_sermon"
    function switchMode(mode: "service" | "live_sermon") {
        if (mode === "live_sermon") openNavTab("live_sermon", Math.max(300, window.innerHeight - 96))
        else openNavTab("show", 0)
    }

    function openSettings() {
        if (settingsDisabled) return
        settingsTab.set("general")
        activePage.set("settings")
    }

    function handleAlerts() {
        activePopup.set("alert")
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
    <span class="brand">
        <span class="brand-mark" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 17V7l4.5 5L12 6l3.5 6L20 7v10" /></svg>
        </span>
        <span>My Worship</span>
    </span>

    <div class="mode-switch" role="group" aria-label="Workspace mode">
        <button type="button" class="mode-btn" class:active={!isLiveSermon} on:click={() => switchMode("service")}>Service</button>
        <button type="button" class="mode-btn" class:active={isLiveSermon} on:click={() => switchMode("live_sermon")}>Live Sermon</button>
    </div>

    <button type="button" class="tb-btn service" data-title="Services (projects)" on:click={openService}>
        <span class="dim">Project</span>
        <span class="name">{$projects[$activeProject || ""]?.name || "Choose"}</span>
    </button>

    <button type="button" class="tb-btn" data-title="Open an upcoming programme as the service lineup" on:click={() => (programmeModalOpen = true)}>
        <LineIcon id="open" />
        <span class="tb-label">Open programme</span>
    </button>

    <div class="spacer" />

    <button
        type="button"
        id="output_window_button"
        class="tb-btn live-btn context #output display {$outputDisplay ? 'on' : 'off'}"
        class:live-on={$outputDisplay}
        data-title={translateText(`menu.${$outputDisplay ? (confirm ? "again_confirm" : "_title_display_stop") : "_title_display"} [Ctrl+O]`, $dictionary)}
        on:click={toggleOutput}
        disabled={disableClick}
    >
        <span class="dot" />
        <span class="name">{$outputDisplay ? "Live" : physicalOutputWindows.length ? "Go on screen" : "No display · Go on screen"}</span>
        {#if $outputDisplay && confirm}
            <div class="click_again" transition:slide>
                <T id="menu.again_confirm" />
            </div>
        {/if}
    </button>

    <button type="button" class="tb-btn save-pill" data-title="Save [Ctrl+S]" on:click={handleSave}>
        <LineIcon id="save" />
        <span class="tb-label">{$saved ? "Saved" : "Save"}</span>
        {#if !$saved}<span class="badge-dot accent" />{/if}
    </button>

    <button type="button" class="tb-btn" data-action="remote" data-title="Remote Settings" disabled={settingsDisabled} on:click={handleRemote}>
        <LineIcon id="remote" />
        <span class="tb-label">Remote</span>
        {#if remoteEnabled}<span class="badge-dot live" />{/if}
    </button>
    <button type="button" class="tb-btn" class:active={$listenStore.panelOpen} data-action="listen" data-title="Listen (Bible verse detection)" on:click={() => toggleListenPanel()}>
        <LineIcon id="listen" />
        <span class="tb-label">Listen</span>
    </button>
    <button type="button" class="tb-btn ap {$autopilotMode}" data-autopilot data-title="Autopilot: {$autopilotMode} [F9 = off]" on:click={() => autopilotPanelOpen.update((a) => !a)}>
        <LineIcon id="autopilot" />
        <span class="tb-label">{autopilotLabel($autopilotMode, $speechModel.ready)}</span>
    </button>
    <button type="button" class="tb-btn" data-action="alerts" data-title={hasUpdateBadge ? `Alerts — Update v${$updateStatus.version} available` : "Alerts"} on:click={handleAlerts}>
        <LineIcon id="alerts" />
        <span class="tb-label">Alerts</span>
        {#if hasUpdateBadge}<span class="badge-dot accent" />{/if}
    </button>

    <div class="tb-divider" />

    <button type="button" class="tb-btn icon-only" class:active={$chatOpen} data-action="chat" data-title="Chat and stage messages" on:click={toggleChat}>
        <LineIcon id="chat" />
        {#if $liveQuickMessage}<span class="badge-dot red" />{:else if $unreadChatCount}<span class="badge-dot accent" />{/if}
    </button>
    <button type="button" class="tb-btn icon-only" class:active={$outLocked} aria-pressed={$outLocked} data-title="Lock outputs [Ctrl+L]" on:click={() => outLocked.set(!$outLocked)}>
        <LineIcon id={$outLocked ? "lock" : "unlock"} />
    </button>
    <HelpGuide showButton={!isWindows} />
    <button type="button" class="tb-btn icon-only" data-title={keyTip("Settings", pageTabKey("settings", !!$special.numberKeys))} disabled={settingsDisabled} on:click={openSettings}>
        <LineIcon id="settings" />
    </button>
    <button type="button" class="tb-btn icon-only" data-title="Undo [Ctrl+Z]" on:click={() => undo()}>
        <LineIcon id="undo" />
    </button>
    <button type="button" class="tb-btn icon-only" data-title="Redo [Ctrl+Y]" on:click={() => redo()}>
        <LineIcon id="redo" />
    </button>
    {#if !isWindows}
        <button class="tb-btn menus context #more_app" data-title="App menu: import, export, history, help and view" on:click|stopPropagation={(e) => openMenuFor(e.currentTarget, e.currentTarget)}><LineIcon id="more" /></button>
    {/if}
</div>

<style>
    .top.toolbar {
        position: relative;
        display: flex;
        align-items: center;
        gap: 7px;
        z-index: 30;
        min-height: 50px;
        height: 50px;
        padding: 0 12px;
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

    .brand {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        font-weight: 600;
        font-size: 13.5px;
        letter-spacing: -0.02em;
        color: var(--text);
        white-space: nowrap;
        flex-shrink: 0;
        margin-right: 2px;
    }
    .brand-mark {
        width: 26px;
        height: 26px;
        border-radius: 7px;
        border: none;
        background: linear-gradient(135deg, #0d9488 0%, #2dd4bf 100%);
        color: #042f2e;
        box-shadow: 0 2px 10px rgba(45, 212, 191, 0.25);
        display: inline-flex;
        align-items: center;
        justify-content: center;
    }
    .mode-switch {
        display: inline-flex;
        align-items: center;
        background: var(--bg-base, #0b0e14);
        border: 1px solid var(--line, rgba(255, 255, 255, 0.075));
        border-radius: 8px;
        padding: 2px;
        gap: 2px;
        flex-shrink: 0;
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
        color: var(--text);
    }
    .mode-btn.active {
        background: var(--bg-elevated, #181d2a);
        color: var(--text);
        box-shadow: 0 1px 2px rgba(0, 0, 0, 0.4), inset 0 1px 0 rgba(255, 255, 255, 0.06);
    }

    .spacer {
        flex: 1;
        min-width: 6px;
    }

    .tb-btn {
        position: relative;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        height: 30px;
        padding: 0 9px;
        border: 1px solid var(--line, #2a2e37);
        border-radius: var(--radius, 6px);
        background: var(--primary, #181b21);
        color: var(--text);
        font: inherit;
        font-weight: 500;
        white-space: nowrap;
        cursor: pointer;
        flex-shrink: 0;
    }
    .tb-btn:hover:not(:disabled) {
        border-color: var(--line-strong, #3b404d);
        background: var(--primary-lighter, #1e222a);
    }
    .tb-btn:disabled {
        opacity: 0.45;
        cursor: default;
    }
    .tb-btn.active {
        border-color: var(--secondary);
        background: var(--secondary-opacity);
    }
    .tb-btn.icon-only {
        width: 30px;
        padding: 0;
        justify-content: center;
    }

    .tb-btn.service .dim {
        color: var(--text-muted);
        font-weight: 400;
    }
    .tb-btn.service .name {
        font-weight: 600;
        max-width: 140px;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .live-btn {
        border-radius: 999px;
        padding: 0 11px;
        background: var(--primary-darkest, #101217);
    }
    .live-btn .dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: var(--text-muted);
        flex-shrink: 0;
    }
    .live-btn.live-on {
        border-color: var(--live, #22c55e);
        background: rgba(34, 197, 94, 0.16);
        color: #bbf7d0;
    }
    .live-btn.live-on .dot {
        background: var(--live, #22c55e);
    }

    .ap.auto {
        border-color: var(--live, #22c55e);
    }
    .ap.suggest {
        border-color: var(--secondary);
    }

    .tb-divider {
        width: 1px;
        height: 20px;
        background: var(--line, #2a2e37);
        margin: 0 2px;
        flex-shrink: 0;
    }

    .badge-dot {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        flex-shrink: 0;
    }
    .badge-dot.live {
        background: var(--live, #22c55e);
    }
    .badge-dot.accent {
        background: var(--secondary, #e04a32);
    }
    .badge-dot.red {
        background: #ef4444;
    }

    .click_again {
        position: absolute;
        top: calc(100% + 4px);
        left: 0;
        padding: 4px 8px;
        border-radius: 4px;
        background: var(--primary-darkest);
        border: 1px solid var(--secondary);
        font-size: 11px;
        z-index: 60;
    }

    .users {
        position: absolute;
        right: 12px;
        top: 52px;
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

    @media (max-width: 1440px) {
        .top.toolbar {
            gap: 4px;
            padding: 0 7px;
            font-size: 11.5px;
        }
        .tb-btn {
            height: 28px;
            padding: 0 7px;
            gap: 4px;
        }
        .tb-btn.icon-only {
            width: 28px;
        }
        .tb-btn.service .name {
            max-width: 96px;
        }
    }
</style>
