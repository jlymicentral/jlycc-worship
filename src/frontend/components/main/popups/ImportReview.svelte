<script lang="ts">
    import { onDestroy } from "svelte"
    import { setTempShows } from "../../../converters/importHelpers"
    import type { ReviewSong } from "../../../converters/importReview"
    import { activePopup, popupData } from "../../../stores"
    import MaterialButton from "../../inputs/MaterialButton.svelte"

    const songs: ReviewSong[] = $popupData.songs || []
    let picked: { [id: string]: boolean } = Object.fromEntries(songs.map((song) => [song.id, !song.duplicate]))
    $: chosen = songs.filter((song) => picked[song.id])

    onDestroy(() => popupData.set({}))

    const firstLines = (song: ReviewSong) => {
        const slide = song.show.slides?.[Object.values(song.show.layouts || {})[0]?.slides?.[0]?.id || ""]
        return (slide?.items?.[0]?.lines || []).map((line) => (line.text || []).map((t) => t.value).join("")).join(" / ")
    }

    function importChosen() {
        // already prepared by the importers
        setTempShows(
            chosen.map(({ id, show }) => ({ id, show })),
            { asIs: true }
        )
    }
</script>

<p>{songs.length} songs found. Songs already in your library are not ticked; importing one adds a copy and changes nothing.</p>

<div class="list" data-testid="import-review-list">
    {#each songs as song (song.id)}
        <label class="song">
            <input type="checkbox" bind:checked={picked[song.id]} />
            <span class="name"
                >{song.show.name}{#if song.duplicate}<small>already in library</small>{/if}</span
            >
            <span class="lines">{firstLines(song)}</span>
        </label>
    {/each}
</div>

<div class="buttons">
    <MaterialButton variant="outlined" on:click={() => activePopup.set(null)}>Cancel</MaterialButton>
    <MaterialButton variant="contained" data-testid="import-review-ok" disabled={!chosen.length} on:click={importChosen}>Import {chosen.length}</MaterialButton>
</div>

<style>
    .list {
        max-height: 55vh;
        min-width: 520px;
        overflow-y: auto;
        margin: 10px 0;
        display: flex;
        flex-direction: column;
        gap: 4px;
    }
    .song {
        display: grid;
        grid-template-columns: auto minmax(0, 220px) minmax(0, 1fr);
        gap: 10px;
        align-items: center;
        padding: 6px 8px;
        border-radius: 6px;
        background: var(--primary-darker);
        cursor: pointer;
    }
    .name,
    .lines {
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
    }
    .lines {
        opacity: 0.6;
        font-size: 0.85em;
    }
    small {
        margin-left: 8px;
        color: var(--secondary);
    }
    .buttons {
        display: flex;
        justify-content: flex-end;
        gap: 8px;
    }
</style>
