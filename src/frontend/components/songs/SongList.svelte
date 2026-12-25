<script lang="ts">
    import { activePopup, activeShow, categories, shows } from "../../stores"
    import { translateText } from "../../utils/language"
    import { songList } from "../../utils/songs"
    import { splitLibrary, undoSplitLibrary } from "../../utils/twoLinesLibrary"
    import LineIcon from "../main/LineIcon.svelte"
    import SelectElem from "../system/SelectElem.svelte"
    import { makingSong, songCategory, songSearch } from "./songsView"

    // only categories that hold a song
    $: all = songList($shows, $categories)
    $: chips = [
        { id: "all", name: "All", count: all.length },
        ...Object.entries($categories)
            .map(([id, c]) => ({ id, name: c.default ? translateText(c.name) : c.name, count: all.filter((a) => a.category === id).length }))
            .filter((c) => c.count),
        { id: "locked", name: "Locked", count: all.filter((a) => a.locked).length }
    ].filter((c) => c.count || c.id === "all")
    $: list = songList($shows, $categories, $songCategory, $songSearch)
</script>

<div class="songs">
    <div class="head">
        <span>Songs <b>{all.length}</b></span>
        <button type="button" class="primary" on:click={() => makingSong.set(true)}>+ Gumawa ng kanta</button>
    </div>
    <input class="edit" type="search" placeholder="Search title" aria-label="Search songs" bind:value={$songSearch} />
    <div class="chips">
        {#each chips as chip}
            <button type="button" class:active={$songCategory === chip.id} on:click={() => songCategory.set(chip.id)}>{chip.name} ({chip.count})</button>
        {/each}
    </div>

    <!-- same ids as the library drawer, so right click gives the same menu -->
    <div class="list context #drawer_show">
        {#each list as song (song.id)}
            <SelectElem id="show_drawer" data={{ id: song.id }} shiftRange={list} draggable>
                <button type="button" class="row context #drawer_show_button" id={song.id} class:active={$activeShow?.id === song.id} on:click={() => activeShow.set({ id: song.id, type: "show" })}>
                    <LineIcon id="songs" />
                    <span class="name">{song.name || "Untitled"}</span>
                    {#if song.locked}<LineIcon id="lock" />{/if}
                </button>
            </SelectElem>
        {:else}
            <p>No songs here yet.</p>
        {/each}
    </div>

    <div class="foot">
        <button type="button" data-title="Import [Ctrl+I]" on:click={() => activePopup.set("import")}>Import</button>
        <button type="button" data-title="Split every song to 2 lines per slide (backup first)" on:click={splitLibrary}>2-line split</button>
        <button type="button" data-title="Undo the last 2-line split" on:click={undoSplitLibrary}>Undo split</button>
    </div>
</div>

<style>
    .songs {
        display: flex;
        flex-direction: column;
        gap: 8px;
        height: 100%;
        padding: 10px;
        overflow: hidden;
        background: var(--primary);
    }
    .head,
    .foot,
    .chips {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
    }
    .head {
        justify-content: space-between;
        font-weight: bold;
        text-transform: uppercase;
        font-size: 12px;
        color: var(--text-muted);
    }
    input {
        padding: 7px 10px;
        border: 1px solid var(--line);
        border-radius: var(--radius);
        background: var(--primary-darker);
        color: var(--text);
        font: inherit;
    }
    button {
        padding: 6px 10px;
        border: 1px solid var(--line);
        border-radius: var(--radius);
        background: var(--primary-lighter);
        color: var(--text);
        font: inherit;
        font-size: 12px;
        font-weight: bold;
        cursor: pointer;
    }
    .primary {
        background: var(--secondary);
        border-color: var(--secondary);
        color: var(--textInvert);
        text-transform: none;
    }
    .chips button.active {
        border-color: var(--secondary);
        background: var(--secondary-opacity);
    }
    .list {
        flex: 1;
        overflow-y: auto;
    }
    .row {
        display: flex;
        align-items: center;
        gap: 10px;
        width: 100%;
        padding: 10px;
        border-color: transparent;
        background: transparent;
        text-align: left;
        font-size: 13px;
    }
    .row:hover {
        background: var(--hover);
    }
    .row.active {
        background: var(--primary-lighter);
        border-color: var(--line-strong);
    }
    .name {
        flex: 1;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    p {
        color: var(--text-muted);
        padding: 10px;
    }
    .foot button {
        flex: 1;
    }
</style>
