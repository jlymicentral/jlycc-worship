<script lang="ts">
    import { drawerTabKey, keyTip } from "../../utils/keytips"
    import { onDestroy } from "svelte"
    import type { DrawerTabIds } from "../../../types/Tabs"
    import { activeDrawerTab, activeEdit, activeFocus, activePage, activePopup, activeProject, activeShow, activeTriggerFunction, categories, dictionary, drawer, drawerOpenedInEdit, drawerTabsData, focusMode, labelsDisabled, mediaOptions, mediaShownCount, os, previousShow, projects, quickTextCache, scriptureSettings, selected, shows, showsCache, templates } from "../../stores"
    import { DEFAULT_DRAWER_HEIGHT, DEFAULT_WIDTH, MENU_BAR_HEIGHT } from "../../utils/common"
    import { startResizing, stopResizing } from "../../utils/cursor"
    import { translateText } from "../../utils/language"
    import { getAccess } from "../../utils/profile"
    import { getNormalizedKey, shouldOpenReplace } from "../../utils/shortcuts"
    import { isTypingTarget } from "../../utils/shortcutsHelper"
    import { ewMoreTabs, ewPrimaryTabs } from "../../values/tabs"
    import Content from "../drawer/Content.svelte"
    import Navigation from "../drawer/Navigation.svelte"
    import { keysToID } from "../helpers/array"
    import { history } from "../helpers/history"
    import { setDrawerTabData } from "../helpers/historyHelpers"
    import Icon from "../helpers/Icon.svelte"
    import { selectTextOnFocus } from "../helpers/inputActions"
    import { setOutput } from "../helpers/output"
    import { loadShows } from "../helpers/setShow"
    import { getLayoutRef } from "../helpers/show"
    import { updateOut } from "../helpers/showActions"
    import T from "../helpers/T.svelte"
    import Button from "../inputs/Button.svelte"
    import MaterialButton from "../inputs/MaterialButton.svelte"
    import Resizeable from "../system/Resizeable.svelte"
    import Info from "./info/Info.svelte"

    const minHeight = 40
    const topHeight = 40
    let maxHeight = window.innerHeight - topHeight - ($os.platform === "win32" ? MENU_BAR_HEIGHT - 0.3 : 0)
    $: height = $drawer.height

    let move = false
    let mouse: null | { x: number; y: number; offsetY: number } = null
    function mousedown(e: any) {
        if (e.target.closest(".search")) return

        startResizing("ns-resize")

        maxHeight = window.innerHeight - topHeight - ($os.platform === "win32" ? MENU_BAR_HEIGHT - 0.3 : 0)
        mouse = {
            x: e.clientX,
            y: e.clientY,
            offsetY: window.innerHeight - height - e.clientY
        }
    }

    // open drawer if autoclosed
    $: if ($activePage === "show" && $drawer.autoclosed) setTimeout(() => drawer.set({ height: $drawer.stored ?? DEFAULT_DRAWER_HEIGHT, stored: null }), 100)

    let animFrame: number | null = null
    function mousemove(e: any) {
        if (!mouse) return

        if ($selected?.id || $selected?.data?.length) selected.set({ id: null, data: [] })

        if (animFrame) return
        animFrame = requestAnimationFrame(() => {
            animFrame = null
            if (!mouse) return

            const newHeight = getHeight(window.innerHeight - e.clientY - mouse.offsetY)
            if (newHeight !== $drawer.height) {
                drawer.set({ height: newHeight, stored: null })

                const isClosed = newHeight <= minHeight
                if (isClosed) drawerOpenedInEdit.set(false)
                else if ($activePage === "edit") drawerOpenedInEdit.set(true)
            }
        })
    }

    function getHeight(height: number) {
        if (height < minHeight * 2) return minHeight
        if (height > maxHeight) return maxHeight
        move = true
        return height
    }

    $: storeHeight = $drawer.stored
    function click(e: any) {
        if ((height > minHeight && e?.target?.closest("button")) || move || e?.target instanceof HTMLInputElement) {
            move = false
            return
        }

        if (height > minHeight) {
            // close drawer
            if (e === null || e?.target.classList.contains("top") || e?.target?.closest(".drawer-handle") || e?.target?.closest("#" + $activeDrawerTab)) closeDrawer()
            drawerOpenedInEdit.set(false)
            return
        }

        // open drawer
        drawer.set({ height: storeHeight === null || storeHeight < DEFAULT_DRAWER_HEIGHT ? DEFAULT_DRAWER_HEIGHT : storeHeight, stored: null })
        if ($activePage === "edit") drawerOpenedInEdit.set(true)

        // if drawer is closed when searching, set category to "all"
        if (e === null && ["shows", "overlays", "templates", "media", "audio"].includes($activeDrawerTab)) {
            if ($activeDrawerTab === "media") mediaOptions.update((a) => ({ ...a, view: "all" }))
            setDrawerTabData($activeDrawerTab, "all")
        }
    }

    function closeDrawer() {
        drawer.set({ height: minHeight, stored: $drawer.stored ?? height })
        drawerOpenedInEdit.set(false)
    }

    function mouseup(e: any) {
        if (!e.target.closest("input") && !e.target.closest(".contextMenu") && !searchValue.length) searchActive = false

        if (animFrame) {
            cancelAnimationFrame(animFrame)
            animFrame = null
        }
        if (mouse) {
            stopResizing()
            mouse = null
        }
        if (!e.target.closest(".top")) move = false
    }

    onDestroy(() => {
        if (animFrame) cancelAnimationFrame(animFrame)
        if (mouse) stopResizing()
    })

    $: activeTab = $activeDrawerTab
    function openDrawerTab(tab: { id: string; name: string; icon: string }) {
        const newId = tab.id as DrawerTabIds
        if ($activeDrawerTab === newId) return

        // open visually immediately
        activeTab = newId

        // allow click event first
        setTimeout(() => {
            activeDrawerTab.set(newId)

            // remove focus for search function to work
            setTimeout(() => (document.activeElement as any)?.blur(), 10)
        }, 10)
    }

    let searchValue = ""
    $: if ($activeDrawerTab) searchValue = ""
    // single space normalization for search input
    const removeWhitespace = (v: string) => v.trim().replace(/\s+/g, " ")
    $: searchValue = removeWhitespace(searchValue) + (searchValue.endsWith(" ") ? " " : "")
    function search() {
        if ($drawer.height > minHeight) return

        click(null)
        // if ($activeDrawerTab === "shows") {
        // }
    }

    let firstMatch: null | any = null
    let searchElem: HTMLInputElement | undefined
    async function keydown(e: KeyboardEvent) {
        if (e.shiftKey || e.altKey) return

        const ctrlKey = e.ctrlKey || e.metaKey ? getNormalizedKey(e) : ""

        if (ctrlKey === "f") {
            if ($activePopup === "show" || shouldOpenReplace()) return
            focusSearch()

            // auto change to "Shows" tab, when closed on a "Media" tab, as commonly people don't change back after adding backgrounds
            // (not really needed as we have Quick search)
            const isClosed = $drawer.height <= minHeight
            const mediaTab = ["media", "audio"].includes($activeDrawerTab)
            if (isClosed && mediaTab) {
                activeDrawerTab.set("shows")
                setDrawerTabData("shows", "all")
            }
        } else if (ctrlKey === "d" && !isTypingTarget(document.activeElement)) {
            if (!$selected?.id && !$activeEdit.items.length) click(null)
        } else if (e.key === "Enter") {
            if (document.activeElement !== searchElem || !searchValue.trim().length || !firstMatch) return
            if ($activeDrawerTab !== "shows") return

            let match = $activeShow?.data?.searchInput === true ? { id: $activeShow.id } : firstMatch

            // create from search
            if (match === "SEARCH_CREATE") {
                const name = searchValue.trim()
                quickTextCache.set({ name: name[0]?.toUpperCase() + name.slice(1), text: "", fromSearch: true })
                activePopup.set("show")
                return
            }

            if (!$activeProject) {
                // open the show
                if ($focusMode) activeFocus.set({ id: match.id, type: "show" })
                else activeShow.set({ id: match.id, type: "show" })
                return
            }

            // play
            if (e.ctrlKey || e.metaKey) {
                const showId = match.id
                await loadShows([showId])
                if (!$showsCache[showId]) return

                let layoutRef = getLayoutRef(showId)
                let firstEnabledIndex = layoutRef.findIndex((a) => !a.data.disabled)
                if (firstEnabledIndex === -1) return

                updateOut("active", firstEnabledIndex, layoutRef)
                setOutput("slide", { id: showId, layout: $showsCache[showId].settings.activeLayout, index: firstEnabledIndex })
                return
            }

            searchElem.select()
            const currentIndex = $focusMode ? $activeFocus?.index : $activeShow?.index
            let newIndex = (currentIndex ?? $projects[$activeProject]?.shows?.length - 1) + 1
            if ($activePage === "show") history({ id: "UPDATE", newData: { key: "shows", index: newIndex, data: { id: match.id } }, oldData: { id: $activeProject }, location: { page: "show", id: "project_ref" } })
            if ($focusMode) activeFocus.set({ ...match, index: newIndex, type: "show" })
            else activeShow.set({ ...match, index: newIndex })
            searchValue = ""
        }
    }

    function searchKeydown(e: KeyboardEvent) {
        if (e.key === "Escape") {
            searchActive = false
            searchValue = ""
        }
    }

    $: if ($activeShow?.type === undefined || $activeShow?.type === "show") previousShow.set(JSON.stringify($activeShow))

    let moreOpen = false
    function ensureDrawerOpen() {
        if ($drawer.height <= minHeight) {
            drawer.set({ height: storeHeight === null || storeHeight < DEFAULT_DRAWER_HEIGHT ? DEFAULT_DRAWER_HEIGHT : storeHeight, stored: null })
            if ($activePage === "edit") drawerOpenedInEdit.set(true)
        }
    }

    function openEwTab(tab: (typeof ewPrimaryTabs)[number]) {
        moreOpen = false
        ensureDrawerOpen()
        const newId = tab.drawerTab as DrawerTabIds
        activeTab = newId
        setTimeout(() => {
            activeDrawerTab.set(newId)
            if (tab.subTab) {
                const targetSub = $categories[tab.subTab] ? tab.subTab : "all"
                setDrawerTabData("shows", targetSub)
            }
            setTimeout(() => (document.activeElement as any)?.blur(), 10)
        }, 10)
    }

    function openMoreTab(id: DrawerTabIds) {
        moreOpen = false
        ensureDrawerOpen()
        activeTab = id
        setTimeout(() => {
            activeDrawerTab.set(id)
            setTimeout(() => (document.activeElement as any)?.blur(), 10)
        }, 10)
    }

    $: activeDrawerLabel =
        ewPrimaryTabs.find((t) => t.id === activePrimaryId)?.label ||
        ewMoreTabs.find((t) => t.id === activeTab)?.label ||
        activeTab

    $: activeSubTab = $drawerTabsData?.shows?.activeSubTab
    $: activePrimaryId =
        activeTab === "shows"
            ? activeSubTab === "presentation"
                ? "presentations"
                : "songs"
            : activeTab === "scripture"
              ? "scriptures"
              : activeTab === "media"
                ? "media"
                : activeTab === "templates"
                  ? "themes"
                  : ""

    $: itemCountLabel = (() => {
        if (activePrimaryId === "songs") {
            const n = Object.values($shows).filter((s) => !s?.category || s.category === "song").length
            return `${n} ${n === 1 ? "song" : "songs"}`
        }
        if (activePrimaryId === "presentations") {
            const n = Object.values($shows).filter((s) => s?.category === "presentation").length
            return `${n} ${n === 1 ? "presentation" : "presentations"}`
        }
        if (activePrimaryId === "themes") {
            const n = Object.keys($templates).length
            return `${n} ${n === 1 ? "theme" : "themes"}`
        }
        if (activePrimaryId === "media") {
            const n = $mediaShownCount
            return `${n} ${n === 1 ? "media item" : "media items"}`
        }
        if (activePrimaryId === "scriptures") return "Scriptures"
        return activeTab
    })()

    function quickAddActive() {
        if (activeTab === "shows") activePopup.set("show")
        else if (activeTab === "templates") activePopup.set("create_template")
        else if (activeTab === "media") activePopup.set("import")
        else moreOpen = true
    }

    let moreBelow = false
    let searchActive = false
    $: if (searchActive) {
        setTimeout(() => {
            searchElem?.focus()
        }, 10)
    }
    $: if ($activeTriggerFunction === "drawer_search") focusSearch()
    function focusSearch() {
        searchActive = false
        setTimeout(() => (searchActive = true))
    }

    function captureKeydown(e: KeyboardEvent) {
        if (e.key === "Escape" && searchValue.length) {
            e.preventDefault()
            e.stopImmediatePropagation()
            searchActive = false
            searchValue = ""
        }
    }

    const hiddenInFocusMode = ["templates", "calendar"]
</script>

<svelte:window on:mouseup={mouseup} on:mousemove={mousemove} on:keydown|capture={captureKeydown} on:keydown={keydown} />

<!-- <Resizeable id="drawer" side="bottom" minWidth={50}> -->
<section class="drawer" style="height: {height}px">
    {#if $activePage !== "show" || height <= minHeight}
    <div
        class="top context #drawer_top"
        on:mousedown={mousedown}
        on:click={click}
        on:keydown={() => {
            // does not work and prevents search input keys
        }}
    >
        <span class="drawer-handle" data-title="Toggle library drawer for dragging to slides [Ctrl+D]" on:dblclick={closeDrawer}>
            {height <= minHeight ? "▸" : "▾"} Library · {activeDrawerLabel}
        </span>

        <div class="ew-tab-actions">
            <button type="button" class="ew-tab-icon" data-title="Add new item" on:click={quickAddActive}>
                <Icon id="add" size={1.0} white />
            </button>
            <div class="ew-more-wrap">
                <button type="button" class="ew-tab-more" class:active={moreOpen} data-title="Switch library drawer" on:click={(e) => {
                    moreBelow = e.currentTarget.getBoundingClientRect().top < (ewPrimaryTabs.length + ewMoreTabs.length) * 30 + 20
                    moreOpen = !moreOpen
                }}>
                    More ▾
                </button>
                {#if moreOpen}
                    <div class="ew-more-menu" class:below={moreBelow} role="menu">
                        {#each ewPrimaryTabs as tab}
                            <button type="button" role="menuitem" data-title={tab.subTab ? tab.label : keyTip(tab.label, drawerTabKey(tab.drawerTab))} class:active={activePrimaryId === tab.id} on:click={() => openEwTab(tab)}>
                                <span>{tab.label}</span>
                            </button>
                        {/each}
                        <div class="ew-more-sep" />
                        {#each ewMoreTabs as mt}
                            <button type="button" role="menuitem" data-title={keyTip(mt.label, drawerTabKey(mt.id))} class:active={activeTab === mt.id} on:click={() => openMoreTab(mt.id)}>
                                <Icon id={mt.icon} size={0.9} white />
                                <span>{mt.label}</span>
                            </button>
                        {/each}
                    </div>
                {/if}
            </div>
        </div>
    </div>
    {/if}

    <div class="content" class:folded={height <= minHeight}>
        <Resizeable id="leftPanelDrawer">
            <div class="ew-left-pane">
                <div class="ew-search-box">
                    <Icon id="search" size={0.85} white />
                    <input bind:this={searchElem} class="ew-search-input search edit drawer_search" type="text" placeholder="Search" data-title="Search library [Ctrl+F]" bind:value={searchValue} on:input={search} on:keydown={searchKeydown} use:selectTextOnFocus />
                    {#if searchValue.length}
                        <button type="button" class="ew-search-clear" data-title="Clear search [Esc]" on:click={() => { searchValue = ""; searchElem?.focus() }}>×</button>
                    {/if}
                    {#if $activePage === "show"}
                        <button type="button" class="ew-tab-icon" data-title="Add new item" on:click={quickAddActive}>
                            <Icon id="add" size={0.9} white />
                        </button>
                        <div class="ew-more-wrap">
                            <button type="button" class="ew-tab-more" class:active={moreOpen} data-title="More library tools" on:click={(e) => {
                                moreBelow = true
                                moreOpen = !moreOpen
                            }}>⋯</button>
                            {#if moreOpen}
                                <div class="ew-more-menu below" role="menu">
                                    {#each ewMoreTabs as mt}
                                        <button type="button" role="menuitem" data-title={keyTip(mt.label, drawerTabKey(mt.id))} class:active={activeTab === mt.id} on:click={() => openMoreTab(mt.id)}>
                                            <Icon id={mt.icon} size={0.9} white />
                                            <span>{mt.label}</span>
                                        </button>
                                    {/each}
                                </div>
                            {/if}
                        </div>
                    {/if}
                </div>
                <Navigation id={$activeDrawerTab} />
            </div>
        </Resizeable>
        <Content id={$activeDrawerTab} bind:searchValue bind:firstMatch />
    </div>

    <div class="ew-drawer-footer" class:folded={height <= minHeight}>
        <span class="ew-footer-spacer" />
        <span class="ew-footer-count">{itemCountLabel}</span>
    </div>
</section>

<style>
    .content.folded,
    .ew-drawer-footer.folded {
        display: none;
    }

    section {
        display: flex;
        flex-direction: column;
        width: 100%;
        height: 100px;
        z-index: 20;

        background-color: var(--primary);

        /* box-shadow: 0 -2px 14px rgb(0 0 0 / 0.12); */
    }

    .top {
        position: relative;
        height: 30px;
        min-height: 30px;
        display: flex;
        align-items: stretch;
        justify-content: space-between;
        background-color: var(--primary-darker);
        border-top: 1px solid var(--line);
        border-bottom: 1px solid var(--line);
        z-index: 5;
    }
    .top::after {
        content: "";
        position: absolute;
        top: -2px;
        width: 100%;
        height: 4px;
        cursor: ns-resize;
    }

    .drawer-handle {
        display: inline-flex;
        align-items: center;
        padding: 0 12px;
        font-size: 12px;
        font-weight: 600;
        color: var(--text-muted);
        cursor: pointer;
        user-select: none;
    }
    .drawer-handle:hover {
        color: var(--text);
    }
    .ew-more-sep {
        height: 1px;
        background: var(--line);
        margin: 3px 4px;
    }

    .ew-tab-actions {
        display: flex;
        align-items: center;
        gap: 2px;
        padding-right: 6px;
        flex-shrink: 0;
    }
    .ew-tab-icon,
    .ew-tab-more {
        height: 22px;
        padding: 0 7px;
        border: 1px solid transparent;
        border-radius: 3px;
        background: transparent;
        color: var(--text-muted);
        font-size: 11px;
        font-weight: 600;
        display: inline-flex;
        align-items: center;
        gap: 4px;
        cursor: pointer;
    }
    .ew-tab-icon:hover,
    .ew-tab-more:hover,
    .ew-tab-more.active {
        background-color: var(--hover);
        border-color: var(--line);
        color: var(--text);
    }
    .ew-more-wrap {
        position: relative;
    }
    .ew-more-menu {
        position: absolute;
        bottom: 100%;
        right: 0;
        margin-bottom: 4px;
        min-width: 140px;
        background-color: var(--primary);
        border: 1px solid var(--line);
        border-radius: var(--radius);
        box-shadow: 0 6px 20px rgba(0, 0, 0, 0.5);
        display: flex;
        flex-direction: column;
        padding: 4px;
        z-index: 50;
    }
    .ew-more-menu.below {
        bottom: auto;
        top: 100%;
    }
    .ew-more-menu button {
        border: none;
        background: transparent;
        color: #e5e5e5;
        font-size: 12px;
        padding: 6px 8px;
        border-radius: 3px;
        display: flex;
        align-items: center;
        gap: 8px;
        cursor: pointer;
        text-align: left;
    }
    .ew-more-menu button:hover,
    .ew-more-menu button.active {
        background-color: var(--secondary-opacity);
        color: var(--text);
    }

    .ew-left-pane {
        display: flex;
        flex-direction: column;
        flex: 1;
        min-height: 0;
        background-color: var(--primary-lighter);
        border-right: 1px solid var(--primary-darkest);
    }
    .ew-search-box {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 4px 6px;
        background-color: #1f1f1f;
        border-bottom: 1px solid var(--primary-lighter);
        flex-shrink: 0;
    }
    .ew-search-input {
        flex: 1;
        min-width: 0;
        height: 22px;
        border: none;
        background: transparent;
        color: #f1f5f9;
        font-size: 12px;
        outline: none;
    }
    .ew-search-input::placeholder {
        color: #888888;
    }
    .ew-search-clear {
        border: none;
        background: transparent;
        color: #a3a3a3;
        font-size: 14px;
        line-height: 1;
        cursor: pointer;
        padding: 0 2px;
    }

    .ew-drawer-footer {
        height: 24px;
        min-height: 24px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 0 8px;
        background-color: var(--primary-darker);
        border-top: 1px solid var(--line);
        color: var(--text-muted);
        font-size: 11px;
        flex-shrink: 0;
    }
    .ew-footer-spacer {
        width: 24px;
    }
    .ew-footer-count {
        font-weight: 500;
    }

    .content {
        display: flex;
        flex: 1;
        min-height: 0;
        justify-content: space-between;
        background-color: var(--primary);
    }
</style>
