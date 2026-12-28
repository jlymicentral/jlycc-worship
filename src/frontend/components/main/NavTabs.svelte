<script lang="ts">
    import { activePage, activePopup, activeProject, mainView, os, projects, projectView, quickSearchActive, showRecentlyUsedProjects, special } from "../../stores"
    import { activeNavTab, openDrawerView, openNavTab, type NavTab } from "../../utils/nav"
    import { ACTIONS } from "../../utils/keymap"
    import { drawerTabKey, keyTip, pageTabKey } from "../../utils/keytips"
    import { menuTarget, openMenuFor } from "../../utils/buttonMenu"
    import { newToast } from "../../utils/common"
    import { history } from "../helpers/history"
    import LineIcon from "./LineIcon.svelte"

    const tabs: { id: Exclude<NavTab, "more_drawer">; label: string }[] = [
        { id: "show", label: "Show" },
        { id: "songs", label: "Songs" },
        { id: "scripture", label: "Scripture" },
        { id: "live_sermon", label: "Live Sermon" },
        { id: "media", label: "Media" },
        { id: "stage", label: "Stage layouts" }
    ]

    function tabTip(id: Exclude<NavTab, "more_drawer">, label: string, numberKeysForSlides: boolean): string {
        if (id === "show" || id === "stage") return keyTip(label, pageTabKey(id, numberKeysForSlides))
        if (id === "scripture" || id === "media") return keyTip(label, drawerTabKey(id))
        return label
    }

    let moreOpen = false
    $: active = activeNavTab($activePage, $mainView)
    const fullH = () => window.innerHeight - 92 - ($os.platform === "win32" ? 25 : 0)
    const open = (tab: Exclude<NavTab, "more_drawer">) => {
        moreOpen = false
        openNavTab(tab, fullH())
    }

    function openMoreDrawer(drawerTab: "shows" | "templates" | "overlays" | "calendar" | "functions" | "audio", subTab?: string) {
        moreOpen = false
        openDrawerView(drawerTab, fullH(), subTab)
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

    function handleOptions(btn: Element) {
        moreOpen = false
        const target = menuTarget()
        if (target) openMenuFor(target, btn)
        else newToast("Click a show, slide or other item first, then press Options.")
    }
</script>

<svelte:window
    on:click={() => (moreOpen = false)}
    on:keydown={(e) => {
        if (e.key === "Escape") moreOpen = false
    }}
/>

<nav aria-label="Main">
    {#each tabs as tab}
        <button type="button" data-tab={tab.id} data-title={tabTip(tab.id, tab.label, !!$special.numberKeys)} class:active={active === tab.id} aria-current={active === tab.id ? "page" : undefined} on:click={() => open(tab.id)}>
            <LineIcon id={tab.id === "live_sermon" ? "listen" : tab.id} />
            {tab.label}
        </button>
    {/each}

    <div class="more-wrap" role="none" on:click|stopPropagation>
        <button type="button" class="more-trigger" data-title="More views and tools" class:active={active === "more_drawer" || $activePage === "edit" || $activePage === "draw"} aria-expanded={moreOpen} on:click={() => (moreOpen = !moreOpen)}>
            <LineIcon id="more" />
            More
        </button>
        {#if moreOpen}
            <div class="more-menu" role="menu">
                <button type="button" role="menuitem" data-title="Presentations" on:click={() => openMoreDrawer("shows", "presentation")}>Presentations</button>
                <button type="button" role="menuitem" data-title={keyTip("Themes", drawerTabKey("templates"))} on:click={() => openMoreDrawer("templates")}>Themes</button>
                <button type="button" role="menuitem" data-title={keyTip("Overlays", drawerTabKey("overlays"))} on:click={() => openMoreDrawer("overlays")}>Overlays</button>
                <button type="button" role="menuitem" data-title={keyTip("Calendar", drawerTabKey("calendar"))} on:click={() => openMoreDrawer("calendar")}>Calendar</button>
                <button type="button" role="menuitem" data-title={keyTip("Functions (Timers · Actions · Variables)", drawerTabKey("functions"))} on:click={() => openMoreDrawer("functions")}>Functions (Timers · Actions · Variables)</button>
                <button type="button" role="menuitem" data-title={keyTip("Audio", drawerTabKey("audio"))} on:click={() => openMoreDrawer("audio")}>Audio</button>
                <button type="button" role="menuitem" data-title="Reports" on:click={() => { moreOpen = false; activePopup.set("reports") }}>Reports</button>
                <button type="button" role="menuitem" data-title="Views" on:click={() => { moreOpen = false; activePopup.set("views") }}>Views</button>
                <div class="sep" />
                <button type="button" role="menuitem" data-title={keyTip("Edit slide", pageTabKey("edit", !!$special.numberKeys))} on:click={() => { moreOpen = false; activePage.set("edit") }}>Edit slide</button>
                <button type="button" role="menuitem" data-title={keyTip("Draw", pageTabKey("draw", !!$special.numberKeys))} on:click={() => { moreOpen = false; activePage.set("draw") }}>Draw</button>
                <div class="sep" />
                <button type="button" role="menuitem" data-action="newProject" data-title="New project" on:click={handleNewProject}>New project</button>
                <button type="button" role="menuitem" data-title={keyTip("Open / Import", ACTIONS.import.def)} on:click={() => { moreOpen = false; activePopup.set("import") }}>Open / Import</button>
                <button type="button" role="menuitem" data-title={keyTip("Quick Search", ACTIONS.quickSearch.def)} on:click={() => { moreOpen = false; quickSearchActive.set(true) }}>Quick Search</button>
                <button type="button" role="menuitem" class="menus" data-title="Options for selected item" on:click={(e) => handleOptions(e.currentTarget)}>Options</button>
                <button type="button" role="menuitem" data-title="Toggle Programme window" on:click={() => { moreOpen = false; special.update((a) => ({ ...a, programmeWindow: { ...a.programmeWindow, open: !a.programmeWindow?.open } })) }}>Programme window</button>
            </div>
        {/if}
    </div>
</nav>

<style>
    nav {
        position: relative;
        display: flex;
        justify-content: center;
        gap: 10px;
        min-height: 40px;
        background: var(--bg-base, #0b0e14);
        border-bottom: 1px solid var(--line, rgba(255, 255, 255, 0.075));
        z-index: 25;
    }
    nav > button,
    .more-trigger {
        display: flex;
        align-items: center;
        gap: 7px;
        height: 40px;
        padding: 0 13px;
        border: none;
        border-bottom: 2px solid transparent;
        background: transparent;
        color: var(--text-muted, #94a3b8);
        font: inherit;
        font-weight: 500;
        font-size: 13px;
        letter-spacing: -0.01em;
        cursor: pointer;
        white-space: nowrap;
    }
    nav > button:hover,
    .more-trigger:hover {
        color: var(--text, #f1f5f9);
    }
    nav > button.active,
    .more-trigger.active {
        color: var(--text, #f1f5f9);
        font-weight: 600;
        border-bottom-color: var(--secondary, #2dd4bf);
    }
    nav > button.active :global(svg),
    .more-trigger.active :global(svg) {
        color: var(--secondary, #2dd4bf);
    }
    .more-wrap {
        position: relative;
        display: flex;
        align-items: stretch;
    }
    .more-menu {
        position: absolute;
        top: calc(100% + 4px);
        right: 0;
        min-width: 240px;
        background: var(--bg-panel, #121620);
        border: 1px solid var(--line-strong, rgba(255, 255, 255, 0.14));
        border-radius: 10px;
        padding: 6px;
        box-shadow: 0 14px 36px rgba(0, 0, 0, 0.6);
        display: flex;
        flex-direction: column;
        gap: 2px;
        z-index: 80;
    }
    .more-menu button {
        width: 100%;
        height: 30px;
        padding: 0 10px;
        border: none;
        border-radius: 5px;
        background: transparent;
        color: var(--text);
        text-align: left;
        font: inherit;
        font-size: 12.5px;
        cursor: pointer;
        white-space: nowrap;
    }
    .more-menu button:hover {
        background: var(--primary-lighter, #252934);
    }
    .sep {
        height: 1px;
        background: var(--line, #2a2e37);
        margin: 4px 2px;
    }
</style>
