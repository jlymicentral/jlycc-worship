<script lang="ts">
    import { activePage, mainView, os } from "../../stores"
    import { activeNavTab, openNavTab, type NavTab } from "../../utils/nav"
    import LineIcon from "./LineIcon.svelte"

    const tabs: { id: NavTab; label: string }[] = [
        { id: "show", label: "Show" },
        { id: "songs", label: "Songs" },
        { id: "scripture", label: "Scripture" },
        { id: "media", label: "Media" },
        { id: "stage", label: "Stage layouts" }
    ]

    $: active = activeNavTab($activePage, $mainView)
    // toolbar + this row (+ the Windows menu bar)
    const open = (tab: NavTab) => openNavTab(tab, window.innerHeight - 90 - ($os.platform === "win32" ? 25 : 0))
</script>

<nav aria-label="Main">
    {#each tabs as tab}
        <button type="button" data-tab={tab.id} class:active={active === tab.id} aria-current={active === tab.id ? "page" : undefined} on:click={() => open(tab.id)}>
            <LineIcon id={tab.id} />
            {tab.label}
        </button>
    {/each}
</nav>

<style>
    nav {
        display: flex;
        justify-content: center;
        gap: 18px;
        min-height: 40px;
        background: var(--primary-darker);
        border-bottom: 1px solid var(--line);
    }
    button {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 0 14px;
        border: none;
        border-bottom: 2px solid transparent;
        background: transparent;
        color: var(--text-muted);
        font: inherit;
        font-weight: bold;
        font-size: 14px;
        cursor: pointer;
    }
    button:hover {
        color: var(--text);
    }
    button.active {
        color: var(--text);
        border-bottom-color: var(--secondary);
    }
    button.active :global(svg) {
        color: var(--secondary);
    }
</style>
