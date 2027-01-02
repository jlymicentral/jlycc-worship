<script lang="ts" context="module">
    import { activePopup, popupData } from "../../../stores"

    export type CloudTab = "songs" | "backgrounds"

    /** Songs and Media list only what is on this computer; this popup lists what can be downloaded. */
    export function openCloudLibrary(tab: CloudTab, search = "") {
        popupData.set({ tab, search })
        activePopup.set("cloud_library")
    }
</script>

<script lang="ts">
    import OnlineSongs from "../../songs/OnlineSongs.svelte"
    import DefaultBackgrounds from "./DefaultBackgrounds.svelte"

    let tab: CloudTab = $popupData?.tab === "backgrounds" ? "backgrounds" : "songs"
    let search = typeof $popupData?.search === "string" ? $popupData.search : ""
</script>

<div class="cloud-library" data-testid="cloud-library">
    <div class="bar">
        <div class="tabs" role="tablist" aria-label="Cloud Library sections">
            {#each [["songs", "Songs"], ["backgrounds", "Backgrounds"]] as [id, label]}
                <button type="button" role="tab" data-cloud-tab={id} aria-selected={tab === id} class:active={tab === id} on:click={() => (tab = id === "backgrounds" ? "backgrounds" : "songs")}>{label}</button>
            {/each}
        </div>
        <input type="search" bind:value={search} placeholder={tab === "songs" ? "Search title or author" : "Search backgrounds"} aria-label="Search Cloud Library" />
    </div>
    <div class="body">
        {#if tab === "songs"}
            <OnlineSongs searchValue={search} />
        {:else}
            <DefaultBackgrounds searchValue={search} />
        {/if}
    </div>
</div>

<style>
    .cloud-library {
        display: flex;
        flex-direction: column;
        gap: 10px;
        width: min(1100px, 86vw);
        height: min(760px, 74vh);
        font-size: 0.85em;
    }
    .bar {
        display: flex;
        align-items: center;
        gap: 10px;
    }
    .tabs {
        display: flex;
        gap: 4px;
    }
    .tabs button {
        padding: 6px 14px;
        border: 1px solid var(--line);
        border-radius: var(--radius);
        background: var(--primary-lighter);
        color: var(--text);
        font: inherit;
        font-weight: 600;
        cursor: pointer;
    }
    .tabs button.active {
        border-color: var(--secondary);
        background: var(--secondary-opacity);
    }
    input {
        flex: 1;
        padding: 7px 10px;
        border: 1px solid var(--line);
        border-radius: var(--radius);
        background: var(--primary-darker);
        color: var(--text);
        font: inherit;
    }
    .body {
        flex: 1;
        min-height: 0;
        display: flex;
        flex-direction: column;
        overflow: auto;
    }
</style>
