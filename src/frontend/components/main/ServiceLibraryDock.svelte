<script lang="ts">
    // Approved J-mw-138 Bottom Library Dock: Songs | Scriptures | Media | Presentations | Themes | Overlays + Search.
    // Reuses existing SongList and drawer/Content components (zero duplicated library logic).
    import { onMount } from "svelte"
    import { activeDrawerTab, activePopup, drawerTabsData, popupData, scriptures } from "../../stores"
    import { ensureBundledBibles } from "../drawer/bible/scripture"
    import Content from "../drawer/Content.svelte"
    import SongList from "../songs/SongList.svelte"
    import { openCloudLibrary } from "./popups/CloudLibrary.svelte"

    type DockTab = "songs" | "scripture" | "media" | "presentations" | "themes" | "overlays"

    const tabs: { id: DockTab; label: string }[] = [
        { id: "songs", label: "Songs" },
        { id: "scripture", label: "Scriptures" },
        { id: "media", label: "Media" },
        { id: "presentations", label: "Presentations" },
        { id: "themes", label: "Themes" },
        { id: "overlays", label: "Overlays" }
    ]

    let activeTab: DockTab = "scripture"
    let searchValue = ""
    let firstMatch: string | null = null

    onMount(async () => {
        await ensureBundledBibles()
        const ids = Object.keys($scriptures).filter((id) => !$scriptures[id]?.api)
        const current = $drawerTabsData.scripture?.activeSubTab
        if (ids.length && (!current || !$scriptures[current])) {
            drawerTabsData.update((a) => {
                a.scripture = { ...(a.scripture || { enabled: true }), activeSubTab: ids[0] }
                return a
            })
        }
    })

    // Sync if external shortcut/menu switches $activeDrawerTab (e.g. Ctrl+B -> scripture, Timers -> functions)
    $: if ($activeDrawerTab === "scripture") activeTab = "scripture"
    $: if ($activeDrawerTab === "media") activeTab = "media"
    $: if ($activeDrawerTab === "templates") activeTab = "themes"
    $: if ($activeDrawerTab === "overlays") activeTab = "overlays"
    $: isExtraDrawerTab = $activeDrawerTab === "functions" || $activeDrawerTab === "calendar" || $activeDrawerTab === "audio"

    function selectTab(id: DockTab) {
        activeTab = id
        searchValue = ""
        if (id === "scripture") {
            activeDrawerTab.set("scripture")
        } else if (id === "media") {
            activeDrawerTab.set("media")
        } else if (id === "presentations") {
            activeDrawerTab.set("shows")
            drawerTabsData.update((a) => {
                a.shows = { ...(a.shows || { enabled: true }), activeSubTab: "presentation" }
                return a
            })
        } else if (id === "themes") {
            activeDrawerTab.set("templates")
        } else if (id === "overlays") {
            activeDrawerTab.set("overlays")
        } else {
            activeDrawerTab.set("shows")
        }
    }

    function setMediaSub(sub: string) {
        drawerTabsData.update((a) => {
            a.media = { ...(a.media || { enabled: true }), activeSubTab: sub }
            return a
        })
    }

    $: contentId = isExtraDrawerTab
        ? $activeDrawerTab
        : activeTab === "scripture"
          ? "scripture"
          : activeTab === "media"
            ? "media"
            : activeTab === "presentations"
              ? "shows"
              : activeTab === "themes"
                ? "templates"
                : activeTab === "overlays"
                  ? "overlays"
                  : "shows"

    $: searchPlaceholder =
        activeTab === "scripture"
            ? "Search verse or topic (e.g. Psalm 23:1) · Ctrl+B"
            : activeTab === "songs"
              ? "Filter songs..."
              : `Search ${activeTab}...`
</script>

<section class="lib-dock" data-testid="service-library-dock" aria-label="Library">
    <header class="lib-head">
        <div class="lib-tabs" role="tablist">
            {#each tabs as tab (tab.id)}
                <button
                    type="button"
                    role="tab"
                    data-lib-tab={tab.id}
                    class="lib-tab"
                    class:active={!isExtraDrawerTab && activeTab === tab.id}
                    aria-selected={!isExtraDrawerTab && activeTab === tab.id}
                    on:click={() => selectTab(tab.id)}
                >
                    {tab.label}
                </button>
            {/each}
            <button type="button" class="lib-tab" data-lib-tab="chord_book" on:click={() => (popupData.set({}), activePopup.set("chord_book"))}>Chord Book</button>
            {#if isExtraDrawerTab}
                <button type="button" role="tab" class="lib-tab active" aria-selected="true">
                    {$activeDrawerTab === "functions" ? "Timers & Actions" : $activeDrawerTab === "calendar" ? "Calendar" : "Audio"}
                </button>
            {/if}
        </div>

        {#if !isExtraDrawerTab && activeTab === "media"}
            <!-- the dock has no media folder list, so this is the way to the Online (YouTube) library -->
            <div class="lib-tabs" role="tablist" aria-label="Media section">
                {#each [["all", "Backgrounds"], ["online", "Online videos"]] as [sub, label]}
                    {@const isActive = (($drawerTabsData.media?.activeSubTab || "all") === "online") === (sub === "online")}
                    <button type="button" role="tab" class="lib-tab" data-media-sub={sub} class:active={isActive} aria-selected={isActive} on:click={() => setMediaSub(sub)}>{label}</button>
                {/each}
            </div>
        {/if}
        {#if !isExtraDrawerTab && (activeTab === "songs" || activeTab === "media")}
            <button type="button" class="lib-tab cloud" data-testid="open-cloud-library" on:click={() => openCloudLibrary(activeTab === "media" ? "backgrounds" : "songs")}>Cloud Library</button>
        {/if}
        <div class="lib-search-wrap">
            {#if activeTab !== "songs" || isExtraDrawerTab}
                <input
                    type="search"
                    class="lib-search"
                    bind:value={searchValue}
                    placeholder={searchPlaceholder}
                    aria-label={searchPlaceholder}
                />
            {/if}
        </div>
    </header>

    <div class="lib-body">
        {#if !isExtraDrawerTab && activeTab === "songs"}
            <div class="songs-wrap">
                <SongList />
            </div>
        {:else}
            <Content id={contentId} bind:searchValue bind:firstMatch />
        {/if}
    </div>
</section>

<style>
    .lib-dock {
        display: flex;
        flex-direction: column;
        height: 100%;
        min-height: 0;
        background: var(--bg-panel, #121620);
        border: 1px solid var(--line, rgba(255, 255, 255, 0.075));
        border-radius: 12px;
        overflow: hidden;
    }

    .lib-head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 6px 10px;
        min-height: 42px;
        padding: 6px 12px;
        border-bottom: 1px solid var(--line, rgba(255, 255, 255, 0.075));
        background: rgba(255, 255, 255, 0.015);
    }

    .lib-tabs {
        display: flex;
        align-items: center;
        gap: 4px;
        min-width: 0;
        overflow-x: auto;
    }

    .lib-tab {
        height: 30px;
        padding: 0 9px;
        flex-shrink: 0;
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
    .lib-tab.cloud {
        border-color: var(--secondary);
        color: var(--text, #f1f5f9);
    }
    .lib-tab:hover {
        color: var(--text, #f1f5f9);
        background: rgba(255, 255, 255, 0.04);
    }
    .lib-tab.active {
        background: var(--bg-elevated, #181d2a);
        border-color: var(--line-strong, rgba(255, 255, 255, 0.14));
        color: var(--text, #f1f5f9);
        font-weight: 600;
        box-shadow: inset 0 -2px 0 var(--secondary, #2dd4bf);
    }

    .lib-search-wrap {
        display: flex;
        align-items: center;
        gap: 8px;
        flex: 0 1 auto;
        min-width: 0;
    }
    .lib-search {
        width: clamp(100px, 14vw, 220px);
        max-width: 100%;
        height: 30px;
        padding: 0 10px;
        border-radius: 7px;
        border: 1px solid var(--line-strong, rgba(255, 255, 255, 0.14));
        background: var(--bg-base, #0b0e14);
        color: var(--text, #f1f5f9);
        font: inherit;
        font-size: 12px;
    }
    .lib-search:focus {
        outline: none;
        border-color: var(--secondary, #2dd4bf);
    }

    .lib-body {
        flex: 1;
        min-height: 0;
        display: flex;
        flex-direction: column;
        overflow: hidden;
    }
    .songs-wrap {
        flex: 1;
        min-height: 0;
        display: flex;
        flex-direction: column;
        overflow: hidden;
    }

    @media (max-width: 1420px) {
        .lib-search {
            width: clamp(90px, 12vw, 150px);
        }
    }
</style>
