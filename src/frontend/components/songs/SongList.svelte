<script lang="ts">
    import type { OnlineSongEntry } from "../../../types/OnlineSong"
    import { activePopup, activeShow, categories, shows, special, textCache } from "../../stores"
    import { newToast } from "../../utils/common"
    import { translateText } from "../../utils/language"
    import { showSearch } from "../../utils/search"
    import { localSongTitleKeys, newSongs, notInLibrary, songList } from "../../utils/songs"
    import { splitLibrary, undoSplitLibrary } from "../../utils/twoLinesLibrary"
    import { normalizeTitleKey } from "../../utils/ytSongLyrics"
    import LocalSavedBadge from "../helpers/LocalSavedBadge.svelte"
    import LineIcon from "../main/LineIcon.svelte"
    import { getTextSnippet } from "../quicksearch/searchHighlight"
    import SelectElem from "../system/SelectElem.svelte"
    import { makingSong, newSongNamed, songCategory, songSearch } from "./songsView"
    import { downloadingId, downloadSong, loadFolder, onlineFolder } from "./onlineFolder"
    import OnlineSongs from "./OnlineSongs.svelte"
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

    $: isOnline = $songCategory === "online"

    $: baseList = isOnline ? [] : songList($shows, $categories, $songCategory, "")
    $: trimmedQuery = $songSearch.trim()
    // Re-run lyric+title search when query, category list, or textCache changes
    $: list = trimmedQuery && $textCache ? showSearch(trimmedQuery, baseList) : baseList

    // songs of the saved Drive folder and of song packs that are not downloaded yet, in the All list only
    $: savedUrl = String($special?.onlineSongsUrl || "").trim()
    $: isAll = $songCategory === "all"
    $: if (isAll && savedUrl && savedUrl !== $onlineFolder.url) void loadFolder(savedUrl)
    $: titles = localSongTitleKeys($shows, $categories)
    $: cloud = isAll ? newSongs(notInLibrary([...(savedUrl ? $onlineFolder.songs : []), ...$packSongs], titles, trimmedQuery), titles) : []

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
            return [author || "Unknown artist", firstLine].filter(Boolean).join(" · ")
        }
        return ""
    }
</script>

<div class="songs">
    <div class="head">
        <span>Songs <b>{all.length}</b></span>
        <button type="button" on:click={addSongPack}>Add song pack</button>
        <button type="button" on:click={() => activePopup.set("import")}>Import</button>
        <button type="button" class="primary" on:click={() => makingSong.set(true)}>+ New song</button>
    </div>
    <input class="edit" type="search" placeholder={isOnline ? "Search online songs by title" : "Search title or lyrics"} aria-label={isOnline ? "Search online songs by title" : "Search songs"} bind:value={$songSearch} />
    <div class="chips" role="tablist" aria-label="Song library views">
        {#each chips as chip}
            <button type="button" role="tab" aria-selected={$songCategory === chip.id} class:active={$songCategory === chip.id} on:click={() => songCategory.set(chip.id)}>{chip.name} ({chip.count})</button>
        {/each}
        <button type="button" role="tab" data-songs-tab="online" aria-selected={isOnline} class:active={isOnline} on:click={() => songCategory.set("online")}>Online</button>
    </div>

    {#if isOnline}
        <OnlineSongs searchValue={$songSearch} />
    {:else}
        <!-- same ids as the library drawer, so right click gives the same menu -->
        <div class="list context #drawer_show" on:scroll={onListScroll}>
            {#if isAll && !savedUrl}
                <button type="button" class="row connect" data-testid="connect-song-folder" on:click={() => songCategory.set("online")}>
                    <LineIcon id="songs" />
                    <span class="row-text">Connect song folder</span>
                </button>
            {:else if isAll && $onlineFolder.loading}
                <p role="status">Loading song folder...</p>
            {:else if isAll && $onlineFolder.error}
                <div class="folder-error" role="alert">
                    <span>{$onlineFolder.error}</span>
                    <button type="button" on:click={() => loadFolder(savedUrl, true)}>Retry</button>
                </div>
            {/if}
            {#each list.slice(0, limit) as song (song.id)}
                {@const sub = subtitleFor(song)}
                <SelectElem id="show_drawer" data={{ id: song.id }} shiftRange={list} draggable>
                    <button type="button" class="row context #drawer_show_button" id={song.id} class:active={$activeShow?.id === song.id} on:click={(e) => openSong(song.id, e)} on:dblclick={cancelNameClick}>
                        <LineIcon id="songs" />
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
                        <button type="button" class="primary" on:click={() => newSongNamed(trimmedQuery)}>Add "{trimmedQuery}" as a new song</button>
                    </div>
                {:else}
                    <p>No songs here yet.</p>
                {/if}
            {/each}
            {#each cloud.slice(0, Math.max(0, limit - list.length)) as entry (entry.id)}
                <div class="row" data-testid="cloud-song-row">
                    <LineIcon id="songs" />
                    <span class="row-text"><span class="name">{entry.name}</span></span>
                    <LocalSavedBadge state={$downloadingId === entry.id ? "downloading" : "cloud"} downloadLabel="Download {entry.name}" disabled={!!$downloadingId} on:download={() => download(entry)} />
                </div>
            {/each}
        </div>

        <div class="foot">
            {#if isAll && ($packSongs.length || $onlineFolder.songs.length)}
                <button type="button" data-testid="remove-downloaded" data-title="Remove unchanged downloaded songs from this computer (asks first)" on:click={removeDownloadedSongs}>Remove downloaded songs</button>
            {/if}
            <button type="button" data-title="Split every song to 2 lines per slide (backup first)" on:click={splitLibrary}>2-line split</button>
            <button type="button" data-title="Undo the last 2-line split" on:click={undoSplitLibrary}>Undo split</button>
        </div>
    {/if}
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
    .folder-error {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 8px 10px;
        font-size: 12px;
        color: #fca5a5;
    }
    .row:hover {
        background: var(--hover);
    }
    .row.active {
        background: var(--primary-lighter);
        border-color: var(--line-strong);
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
