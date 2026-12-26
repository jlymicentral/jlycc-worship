<script lang="ts">
    import { checkSpeechModel, speechModel } from "../drawer/bible/speechModel"
    import { autopilotLabel } from "../drawer/bible/autopilotLabel"
    import { onMount } from "svelte"
    onMount(() => void checkSpeechModel())
    import { ACTIONS } from "../../utils/keymap"
    import { keyTip } from "../../utils/keytips"
    import { menuTarget, openMenuFor, rememberMenuTarget } from "../../utils/buttonMenu"
    import { newToast } from "../../utils/common"
    import { slide } from "svelte/transition"
    import { hasAlertsUpdate } from "../../../electron/updateLogic"
    import { activeEdit, activePage, activePopup, activeProfile, activeProject, activeShow, cloudUsers, dictionary, disabledServers, outLocked, outputDisplay, outputs, profiles, projects, projectView, quickSearchActive, saved, settingsTab, showRecentlyUsedProjects } from "../../stores"
    import { listenUpdateStatus, updateStatus } from "../../utils/updateStatus"
    import { getCloudUsers } from "../../utils/cloudSync"
    import { translateText } from "../../utils/language"
    import { save } from "../../utils/save"
    import { DEFAULT_DISPLAY_NAME } from "../../utils/SocketHelper"
    import { settingsTabs } from "../../values/tabs"
    import { history, redo, undo } from "../helpers/history"
    import Icon from "../helpers/Icon.svelte"
    import { toggleOutputs } from "../helpers/output"
    import T from "../helpers/T.svelte"
    import { chatOpen, liveQuickMessage, toggleChat, unreadChatCount } from "../chat/chat"
    import { autopilotMode, autopilotPanelOpen } from "../drawer/bible/autopilot"
    import ListenPanel from "../drawer/bible/ListenPanel.svelte"
    import { listenStore, toggleListenPanel } from "../drawer/bible/listenStore"
    import EwExtrasModal from "./popups/EwExtrasModal.svelte"
    import HelpGuide from "./HelpGuide.svelte"
    import LineIcon from "./LineIcon.svelte"
    import { openNavTab } from "../../utils/nav"
    import { reportFailure } from "../../ai/failureStore"

    export let isWindows = false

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

    function handleNew() {
        openNavTab("show", 0)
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

    function openService() {
        openNavTab("show", 0)
        activeProject.set(null)
        projectView.set(true)
    }

    function openSettings() {
        if (settingsDisabled) return
        settingsTab.set("general")
        activePage.set("settings")
    }

    function handleAlerts() {
        activePopup.set("alert")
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
    <span class="brand">My Worship</span>

    <button class="tb-btn service" data-title="Services (projects)" on:click={openService}>
        <span class="dim">Service</span>
        <span class="name">{$projects[$activeProject || ""]?.name || "Choose"}</span>
    </button>
    <button class="tb-btn" data-action="newProject" data-title="New Project" on:click={handleNew}><LineIcon id="new" /><span class="tb-label">New</span></button>
    <button class="tb-btn" data-title={keyTip("Open / Import", ACTIONS.import.def)} on:click={handleOpen}><LineIcon id="open" /><span class="tb-label">Open</span></button>
    <button class="tb-btn" data-title="Save [Ctrl+S]" on:click={handleSave}>
        <LineIcon id="save" />
        <span class="tb-label">Save</span>
        {#if !$saved}<span class="badge-dot accent" />{/if}
    </button>
    <button class="tb-btn" data-title={keyTip("Web / Quick Search", ACTIONS.quickSearch.def)} on:click={handleWeb}><LineIcon id="search" /><span class="tb-label">Search</span></button>

    <div class="spacer" />

    <button
        id="output_window_button"
        class="tb-btn live-btn context #output display {$outputDisplay ? 'on' : 'off'}"
        class:live-on={$outputDisplay}
        data-title={translateText(`menu.${$outputDisplay ? (confirm ? "again_confirm" : "_title_display_stop") : "_title_display"} [Ctrl+O]`, $dictionary)}
        on:click={toggleOutput}
        disabled={noPhysicalOutputWindows}
    >
        <span class="dot" />
        <span class="name">{$outputDisplay ? "Live" : "Go on screen"}</span>
        {#if $outputDisplay && confirm}
            <div class="click_again" transition:slide>
                <T id="menu.again_confirm" />
            </div>
        {/if}
    </button>
    {#if !$outputDisplay && !physicalOutputWindows.length}
        <button class="tb-btn warn" data-title={translateText("No 'physical' outputs available!")} on:click={openOutputSettings}>No screen</button>
    {/if}

    <button class="tb-btn" data-action="remote" data-title="Remote Settings" disabled={settingsDisabled} on:click={handleRemote}>
        <LineIcon id="remote" />
        <span class="tb-label">Remote</span>
        {#if remoteEnabled}<span class="badge-dot live" />{/if}
    </button>
    <button class="tb-btn" data-title="Preacher and Operator views for phone or tablet" on:click={() => activePopup.set("views")}><LineIcon id="views" /><span class="tb-label">Views</span></button>
    <button class="tb-btn" class:active={$listenStore.panelOpen} data-action="listen" data-title="Listen (Bible verse detection)" on:click={() => toggleListenPanel()}><LineIcon id="listen" /><span class="tb-label">Listen</span></button>
    <button class="tb-btn ap {$autopilotMode}" data-autopilot data-title="Autopilot: {$autopilotMode} [F9 = off]" on:click={() => autopilotPanelOpen.update((a) => !a)}>
        <LineIcon id="autopilot" />
        <span class="tb-label">{autopilotLabel($autopilotMode, $speechModel.ready)}</span>
    </button>
    <button class="tb-btn" class:active={$chatOpen} data-action="chat" data-title="Chat and stage messages" on:click={toggleChat}>
        <LineIcon id="chat" />
        {#if $liveQuickMessage}<span class="badge-dot red" />{:else if $unreadChatCount}<span class="badge-dot accent" />{/if}
    </button>
    <button class="tb-btn" data-action="alerts" data-title={hasUpdateBadge ? `Alerts — Update v${$updateStatus.version} available` : "Alerts"} on:click={handleAlerts}>
        <LineIcon id="alerts" />
        {#if hasUpdateBadge}<span class="badge-dot accent" />{/if}
    </button>

    <div class="tb-divider" />

    <!-- Windows has these in the menu bar -->
    <HelpGuide showButton={!isWindows} />
    <button class="tb-btn" data-title="Undo" on:click={() => undo()}><LineIcon id="undo" /></button>
    <button class="tb-btn" data-title="Redo" on:click={() => redo()}><LineIcon id="redo" /></button>
    <button class="tb-btn" class:active={$outLocked} aria-pressed={$outLocked} data-title="Lock outputs [Ctrl+L]" on:click={() => outLocked.set(!$outLocked)}><LineIcon id={$outLocked ? "lock" : "unlock"} /></button>
    <!-- class "menus": pressing these keeps the current selection -->
    <button class="tb-btn menus" data-title="Options for the item you clicked last (same as right-click)" on:click|stopPropagation={(e) => handleOptions(e.currentTarget)}><LineIcon id="options" /></button>
    {#if !isWindows}
        <button class="tb-btn menus context #more_app" data-title="More: import, export, history, help and view" on:click|stopPropagation={(e) => openMenuFor(e.currentTarget, e.currentTarget)}><LineIcon id="more" /></button>
    {/if}
    <button class="tb-btn" data-title="Settings" disabled={settingsDisabled} on:click={openSettings}><LineIcon id="settings" /></button>
</div>

<style>
    .top.toolbar {
        position: relative;
        display: flex;
        align-items: center;
        gap: 2px;
        z-index: 30;
        min-height: 48px;
        height: 48px;
        padding: 0 10px;
        background: var(--primary);
        border-bottom: 1px solid var(--line);
        user-select: none;
        font-size: 13px;
    }

    .top.drag {
        -webkit-app-region: drag;
    }
    .top.drag :global(button) {
        -webkit-app-region: no-drag;
    }

    .brand {
        font-weight: bold;
        margin-right: 8px;
        white-space: nowrap;
    }
    .spacer {
        flex: 1;
        height: 100%;
    }

    .tb-btn {
        position: relative;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        min-width: 32px;
        height: 32px;
        padding: 0 8px;
        border: 1px solid transparent;
        border-radius: var(--radius);
        background: transparent;
        color: var(--text);
        font: inherit;
        white-space: nowrap;
        cursor: pointer;
    }
    .tb-btn:hover:not(:disabled) {
        background-color: var(--hover);
        border-color: var(--line);
    }
    .tb-btn.active {
        background-color: var(--secondary-opacity);
        border-color: var(--secondary);
    }
    .tb-btn:disabled {
        opacity: 0.42;
        cursor: default;
    }

    .service {
        border-color: var(--line);
        max-width: 260px;
    }
    .service .name {
        font-weight: bold;
        overflow: hidden;
        text-overflow: ellipsis;
    }
    .dim {
        color: var(--text-muted);
    }

    .tb-btn.ap.auto {
        color: var(--live);
        border-color: var(--live);
        background-color: var(--live-soft);
    }
    .tb-btn.ap.suggest {
        color: var(--secondary);
        border-color: var(--secondary);
        background-color: var(--secondary-opacity);
    }

    .live-btn {
        border-color: var(--line);
    }
    .live-btn.live-on {
        border-color: var(--live);
        background-color: var(--live-soft);
    }
    .dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: var(--text-muted);
    }
    .live-on .dot {
        background: var(--live);
    }
    .warn {
        color: var(--secondary);
    }

    /* icons alone on smaller screens; every button keeps its tooltip */
    @media (max-width: 1599px) {
        .tb-label,
        .brand {
            display: none;
        }
    }

    .tb-divider {
        width: 1px;
        height: 24px;
        margin: 0 4px;
        background: var(--line);
    }

    .badge-dot {
        position: absolute;
        top: 3px;
        right: 3px;
        width: 7px;
        height: 7px;
        border-radius: 50%;
    }
    .badge-dot.red {
        background-color: var(--danger);
    }
    .badge-dot.accent {
        background-color: var(--secondary);
    }
    .badge-dot.live {
        background-color: var(--live);
    }

    .click_again {
        position: absolute;
        bottom: 0;
        inset-inline-end: 0;
        transform: translateY(100%);
        font-size: 11px;
        padding: 4px 10px;
        background-color: var(--primary-darkest);
        border: 1px solid var(--danger);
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
