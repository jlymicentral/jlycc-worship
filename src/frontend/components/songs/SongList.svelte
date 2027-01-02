<script lang="ts">
    import type { OnlineSongEntry } from "../../../types/OnlineSong"
    import { activePopup, activeShow, categories, shows, special, textCache } from "../../stores"
    import { newToast } from "../../utils/common"
    import { translateText } from "../../utils/language"
    import { showSearch } from "../../utils/search"
    import { localSongTitleKeys, newSongs, notInLibrary, songList, songThumb } from "../../utils/songs"
    import { splitLibrary, undoSplitLibrary } from "../../utils/twoLinesLibrary"
    import { normalizeTitleKey } from "../../utils/ytSongLyrics"
    import LocalSavedBadge from "../helpers/LocalSavedBadge.svelte"
    import LineIcon from "../main/LineIcon.svelte"
    import { getTextSnippet } from "../quicksearch/searchHighlight"
    import SelectElem from "../system/SelectElem.svelte"
    import { makingSong, newSongNamed, songCategory, songSearch } from "./songsView"
    import { downloadingId, downloadSong, loadFolder, onlineFolder } from "./onlineFolder"
    import { openCloudLibrary } from "../main/popups/CloudLibrary.svelte"
    import { cancelNameClick, songNameClicked } from "./lyricsPopup"
    import { addSongPack, packSongs, removeDownloadedSongs } from "./songPack"

    // only categories that hold a song
    $: all = songList($shows, $categories)
    $: chips = [
        { id: "all", name: "All", count: all.length },
        ...Object.entries($categories)
            .map(([id, c]) => ({ id, name: c.default ? translateText(c.name) : c.name, count: all.filter((a) => a.category === id).length }))
            .filter((c) => c.count),
        { id: "locked", name: "Locked", count: all.filter((a) => a.locked).length }
    ].filter((c) => c.count || c.id === "all")

    $: baseList = songList($shows, $categories, $songCategory, "")
    $: trimmedQuery = $songSearch.trim()
    // Re-run lyric+title search when query, category list, or textCache changes
    $: list = trimmedQuery && $textCache ? showSearch(trimmedQuery, baseList) : baseList

    // only what is on this computer: song packs not imported yet, in the All list; Drive folder songs are in the Cloud Library
    $: savedUrl = String($special?.onlineSongsUrl || "").trim()
    $: isAll = $songCategory === "all"
    // still loaded, so "Remove downloaded songs" knows the folder songs
    $: if (isAll && savedUrl && savedUrl !== $onlineFolder.url) void loadFolder(savedUrl)
    $: titles = localSongTitleKeys($shows, $categories)
    $: cloud = isAll ? newSongs(notInLibrary($packSongs, titles, trimmedQuery), titles) : []

    // a pack can hold 2000 titles: render a slice, and more as the end comes near
    const SLICE = 100
    let limit = SLICE
    $: resetSlice($songCategory, trimmedQuery)
    function resetSlice(..._changed: string[]) {
        limit = SLICE
    }
    function onListScroll(e: Event) {
        const el = e.currentTarget as HTMLElement
        if (el.scrollHeight - el.scrollTop - el.clientHeight < 600 && limit < list.length + cloud.length) limit += SLICE
    }

    // the name also opens the lyrics, the rest of the row only selects
    function openSong(id: string, e: MouseEvent) {
        activeShow.set({ id, type: "show" })
        if (!e.ctrlKey && !e.metaKey && !e.shiftKey && (e.target as HTMLElement).closest(".name-text")) songNameClicked(id)
    }

    async function download(entry: OnlineSongEntry) {
        const { outcome, message } = await downloadSong(entry)
        if (outcome !== "imported") newToast(message)
    }

    // Count normalized titles so duplicate-title songs show artist + first lyric line
    $: titleCounts = list.reduce((map, s) => {
        const k = normalizeTitleKey(s.name || "")
        if (k) map.set(k, (map.get(k) || 0) + 1)
        return map
    }, new Map<string, number>())

    function subtitleFor(song: any): string {
        const raw = String($textCache[song.id] || "").trim()
        const author = String(song.quickAccess?.metadata?.author || "").trim()
        const isDupTitle = (titleCounts.get(normalizeTitleKey(song.name || "")) || 0) > 1

        if (trimmedQuery.length >= 2) {
            const matched = getTextSnippet(raw, trimmedQuery, isDupTitle ? "" : song.name || "")
            if (matched) return author && isDupTitle ? `${author} · ${matched}` : matched
        }
        if (isDupTitle) {
            const firstLine = raw ? raw.slice(0, 64) + (raw.length > 64 ? "…" : "") : ""
            return [author, firstLine].filter(Boolean).join(" · ")
        }
        return author
    }
</script>

<div class="songs">
    <div class="head">
        <span>Songs <b>{all.length}</b></span>
        <button type="button" on:click={addSongPack}>Add song pack</button>
        <button type="button" on:click={() => activePopup.set("import")}>Import</button>
        <button type="button" class="primary" on:click={() => makingSong.set(true)}>+ New song</button>
    </div>
    <input class="edit" type="search" placeholder="Search title or lyrics" aria-label="Search songs" bind:value={$songSearch} />
    <div class="chips" role="tablist" aria-label="Song library views">
        {#each chips as chip}
            <button type="button" role="tab" aria-selected={$songCategory === chip.id} class:active={$songCategory === chip.id} on:click={() => songCategory.set(chip.id)}>{chip.name} ({chip.count})</button>
        {/each}
    </div>

    <!-- same ids as the library drawer, so right click gives the same menu -->
    <div class="list context #drawer_show" on:scroll={onListScroll}>
        {#each list.slice(0, limit) as song (song.id)}
            {@const sub = subtitleFor(song)}
            {@const thumb = songThumb(song.name || "Untitled")}
            <SelectElem id="show_drawer" data={{ id: song.id }} shiftRange={list} draggable>
                <button type="button" class="row context #drawer_show_button" id={song.id} class:active={$activeShow?.id === song.id} on:click={(e) => openSong(song.id, e)} on:dblclick={cancelNameClick}>
                    <span class="song-thumb" style="background: {thumb.bg}" aria-hidden="true">{thumb.letter}</span>
                    <span class="row-text">
                        <span class="name"><span class="name-text">{song.name || "Untitled"}</span></span>
                        {#if sub}<span class="sub">{sub}</span>{/if}
                    </span>
                    {#if song.locked}<LineIcon id="lock" />{/if}
                </button>
            </SelectElem>
        {:else}
            {#if cloud.length}
                <!-- only songs not downloaded yet -->
            {:else if trimmedQuery}
                <div class="empty-search">
                    <p>No songs matched "{trimmedQuery}".</p>
                    <button type="button" class="primary" data-testid="search-cloud-library" on:click={() => openCloudLibrary("songs", trimmedQuery)}>Search in Cloud Library</button>
                    <button type="button" on:click={() => newSongNamed(trimmedQuery)}>Add "{trimmedQuery}" as a new song</button>
                </div>
            {:else}
                <p>No songs here yet.</p>
            {/if}
        {/each}
        {#each cloud.slice(0, Math.max(0, limit - list.length)) as entry (entry.id)}
            {@const thumb = songThumb(entry.name)}
            <div class="row" data-testid="cloud-song-row">
                <span class="song-thumb" style="background: {thumb.bg}" aria-hidden="true">{thumb.letter}</span>
                <span class="row-text"><span class="name">{entry.name}</span></span>
                <LocalSavedBadge state={$downloadingId === entry.id ? "downloading" : "cloud"} downloadLabel="Download {entry.name}" disabled={!!$downloadingId} on:download={() => download(entry)} />
            </div>
        {/each}
    </div>

    <div class="foot">
        {#if isAll && ($packSongs.length || savedUrl)}
            <button type="button" data-testid="remove-downloaded" data-title="Remove unchanged downloaded songs from this computer (asks first)" on:click={removeDownloadedSongs}>Remove downloaded songs</button>
        {/if}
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
    .head span {
        flex: 1;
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
        padding: 8px 10px;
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
    .song-thumb {
        width: 28px;
        height: 28px;
        border-radius: 6px;
        flex-shrink: 0;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 13px;
        font-weight: 700;
        color: #fff;
        user-select: none;
    }
    .row-text {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 2px;
    }
    .name {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .sub {
        font-size: 11px;
        font-weight: normal;
        color: var(--text-muted);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .empty-search {
        padding: 10px;
        display: flex;
        flex-direction: column;
        gap: 8px;
        align-items: flex-start;
    }
    p {
        color: var(--text-muted);
        padding: 10px;
        margin: 0;
    }
    .foot button {
        flex: 1;
    }
</style>
