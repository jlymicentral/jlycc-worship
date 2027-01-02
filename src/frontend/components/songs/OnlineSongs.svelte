<script lang="ts">
    import { onMount } from "svelte"
    import type { OnlineSongEntry } from "../../../types/OnlineSong"
    import { categories, shows, special } from "../../stores"
    import { localSongTitleKeys, notInLibrary } from "../../utils/songs"
    import LocalSavedBadge from "../helpers/LocalSavedBadge.svelte"
    import { downloadingId, downloadSong, fetchEntry, loadFolder, onlineFolder, onlinePreviews, removeFolder } from "./onlineFolder"
    import { chordsLabel, filterCloudSongs, type CloudSongFilter } from "./cloudSongs"

    export let searchValue = ""

    let folderInput = ""
    let editingLink = false
    let filter: CloudSongFilter = "all"

    let selected: OnlineSongEntry | null = null
    let previewLoading = false
    let previewError = ""
    let statusMessage = ""

    $: savedUrl = String($special?.onlineSongsUrl || "").trim()
    $: if (savedUrl && savedUrl !== $onlineFolder.url && !$onlineFolder.loading && !editingLink) {
        void loadFolder(savedUrl)
    }
    $: songs = $onlineFolder.songs
    $: loadingList = $onlineFolder.loading
    $: listError = $onlineFolder.error

    $: existingTitles = localSongTitleKeys($shows, $categories)
    // one pass for the whole list: a folder can hold 2000+ songs
    $: missingIds = new Set(notInLibrary(songs, existingTitles).map((s) => s.id))
    $: filtered = filterCloudSongs(songs, searchValue, filter, missingIds)
    $: activePreview = selected ? $onlinePreviews[selected.id]?.preview || null : null

    // render a slice, and more as the end comes near
    const SLICE = 100
    let limit = SLICE
    $: resetSlice(searchValue, filter)
    function resetSlice(..._changed: string[]) {
        limit = SLICE
    }
    function onListScroll(e: Event) {
        const el = e.currentTarget as HTMLElement
        if (el.scrollHeight - el.scrollTop - el.clientHeight < 600 && limit < filtered.length) limit += SLICE
    }

    const badgeState = (entry: OnlineSongEntry, missing: Set<string>, busyId: string) => (!missing.has(entry.id) ? "local" : busyId === entry.id ? "downloading" : "cloud")

    onMount(() => {
        if (savedUrl) {
            folderInput = savedUrl
            void loadFolder(savedUrl)
        }
    })

    async function saveLink() {
        if (!folderInput.trim()) return
        statusMessage = ""
        if (await loadFolder(folderInput, true)) editingLink = false
    }

    function startChangeLink() {
        folderInput = savedUrl
        editingLink = true
        onlineFolder.update((f) => ({ ...f, error: "" }))
    }

    function removeLink() {
        removeFolder()
        folderInput = ""
        selected = null
        statusMessage = ""
        editingLink = false
    }

    async function openPreview(entry: OnlineSongEntry) {
        selected = entry
        previewError = ""
        if ($onlinePreviews[entry.id]) {
            previewLoading = false
            return
        }
        previewLoading = true
        const fetched = await fetchEntry(entry)
        if (selected?.id !== entry.id) return
        previewLoading = false
        if (!fetched.ok) previewError = fetched.error
    }

    // one at a time: every download button waits while one runs
    async function downloadOne(entry: OnlineSongEntry) {
        if ($downloadingId) return
        statusMessage = (await downloadSong(entry)).message
    }
</script>

<div class="online-songs" data-testid="online-songs-view">
    {#if !savedUrl || editingLink}
        <form class="link-form" data-testid="connect-song-folder" on:submit|preventDefault={saveLink}>
            <label for="online-songs-folder-url" class="field-label">Connect a song folder: public Google Drive folder link (.show songs)</label>
            <div class="link-row">
                <input id="online-songs-folder-url" type="url" class="link-input" bind:value={folderInput} placeholder="https://drive.google.com/drive/folders/..." aria-label="Google Drive folder link" disabled={loadingList} />
                <button type="submit" class="btn primary" disabled={loadingList || !folderInput.trim()}>
                    {loadingList ? "Loading..." : "Connect folder"}
                </button>
                {#if savedUrl && editingLink}
                    <button type="button" class="btn" on:click={() => (editingLink = false)}>Cancel</button>
                {/if}
            </div>
            <p class="hint">Paste a public Google Drive folder containing .show song files. No login or API key needed.</p>
        </form>
    {:else}
        <div class="toolbar">
            <div class="filters" role="tablist" aria-label="Song filters">
                {#each [["all", "All"], ["chords", "With chords"], ["missing", "Not downloaded"]] as [id, label]}
                    <button type="button" role="tab" class="chip" data-cloud-filter={id} aria-selected={filter === id} class:active={filter === id} on:click={() => (filter = id === "chords" ? "chords" : id === "missing" ? "missing" : "all")}>{label}</button>
                {/each}
                <span class="summary" role="status">{filtered.length} / {songs.length} songs</span>
            </div>
            <div class="toolbar-actions">
                <button type="button" class="btn" on:click={() => loadFolder(savedUrl, true)} disabled={loadingList}>
                    {loadingList ? "Refreshing..." : "Refresh"}
                </button>
                <button type="button" class="btn" on:click={startChangeLink}>Change link</button>
                <button type="button" class="btn" on:click={removeLink}>Remove</button>
            </div>
        </div>
    {/if}

    {#if listError}
        <p class="error" role="alert">{listError}</p>
    {/if}
    {#if statusMessage}
        <p class="status" role="status">{statusMessage}</p>
    {/if}

    {#if savedUrl && !editingLink}
        <div class="split">
            <div class="song-table" role="table" aria-label="Cloud songs">
                <div class="row head" role="row">
                    <span role="columnheader">Title</span>
                    <span role="columnheader">Author</span>
                    <span role="columnheader" class="center">Chords</span>
                    <span role="columnheader" class="center"><span class="sr-only">Download</span></span>
                </div>
                <div class="rows" role="rowgroup" on:scroll={onListScroll}>
                    {#if loadingList && !songs.length}
                        <p class="empty">Loading song list from Google Drive...</p>
                    {:else}
                        {#each filtered.slice(0, limit) as entry (entry.id)}
                            {@const chords = chordsLabel(entry.chords)}
                            <!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions a11y-interactive-supports-focus -->
                            <div class="row" class:active={selected?.id === entry.id} role="row" data-testid="cloud-song-row" on:click={() => openPreview(entry)}>
                                <span role="cell" class="title-cell">
                                    <button type="button" class="entry-title" aria-label="Preview lyrics for {entry.name}" on:click|stopPropagation={() => openPreview(entry)}>{entry.name}</button>
                                </span>
                                <span role="cell" class="author" title={entry.author || ""}>{entry.author || ""}</span>
                                <span role="cell" class="center chords {chords.kind}" aria-label={chords.label} title={chords.label}>{chords.glyph}</span>
                                <span role="cell" class="center">
                                    <LocalSavedBadge state={badgeState(entry, missingIds, $downloadingId)} downloadLabel="Download {entry.name}" disabled={!!$downloadingId} on:download={() => downloadOne(entry)} />
                                </span>
                            </div>
                        {:else}
                            <p class="empty">{searchValue.trim() ? `No cloud songs matched "${searchValue.trim()}".` : filter === "all" ? "No .show songs found in this folder." : "No songs match this filter."}</p>
                        {/each}
                    {/if}
                </div>
            </div>

            {#if selected}
                <aside class="preview" data-testid="online-song-preview" aria-label="Lyrics preview">
                    <div class="preview-head">
                        <div class="preview-meta">
                            <strong>{activePreview?.title || selected.name}</strong>
                            {#if activePreview?.author || activePreview?.copyright}
                                <span class="sub">{[activePreview.author, activePreview.copyright].filter(Boolean).join(" · ")}</span>
                            {/if}
                        </div>
                        <div class="preview-actions">
                            <LocalSavedBadge state={badgeState(selected, missingIds, $downloadingId)} downloadLabel="Download {selected.name}" localText="On this computer" disabled={!!$downloadingId} on:download={() => selected && downloadOne(selected)} />
                            <button type="button" class="btn small" aria-label="Close lyrics preview" on:click={() => (selected = null)}>Close</button>
                        </div>
                    </div>

                    <div class="preview-body">
                        {#if previewLoading}
                            <p class="empty">Loading lyrics preview...</p>
                        {:else if previewError}
                            <p class="error" role="alert">{previewError}</p>
                        {:else if activePreview?.slides?.length}
                            {#each activePreview.slides as slide}
                                <div class="slide-block">
                                    {#if slide.group}<div class="slide-group">{slide.group}</div>{/if}
                                    {#each slide.lines as line, i}
                                        {#if slide.chords?.[i]}<p class="chord-line" aria-label="Chords">{slide.chords[i]}</p>{/if}
                                        <p class="slide-line" class:mono={!!slide.chords}>{line}</p>
                                    {/each}
                                </div>
                            {/each}
                        {:else}
                            <p class="empty">No lyric text found in this song.</p>
                        {/if}
                    </div>
                </aside>
            {/if}
        </div>
    {/if}
</div>

<style>
    .online-songs {
        display: flex;
        flex-direction: column;
        gap: 8px;
        flex: 1;
        min-height: 0;
        overflow: hidden;
    }

    .link-form {
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding: 10px;
        border: 1px solid var(--line);
        border-radius: var(--radius);
        background: var(--primary-darker);
    }
    .field-label {
        font-size: 12px;
        font-weight: 600;
    }
    .link-row {
        display: flex;
        gap: 6px;
        flex-wrap: wrap;
    }
    .link-input {
        flex: 1;
        min-width: 200px;
        padding: 7px 10px;
        border: 1px solid var(--line);
        border-radius: var(--radius);
        background: var(--primary-darkest);
        color: var(--text);
        font: inherit;
        font-size: 12.5px;
    }
    .hint {
        margin: 0;
        font-size: 11.5px;
        color: var(--text-muted);
    }

    .toolbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
    }
    .summary {
        font-size: 12px;
        color: var(--text-muted);
    }
    .toolbar-actions {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
    }

    .split {
        display: flex;
        gap: 10px;
        flex: 1;
        min-height: 0;
        overflow: hidden;
    }

    .filters {
        display: flex;
        align-items: center;
        gap: 4px;
        flex-wrap: wrap;
    }
    .chip {
        padding: 4px 10px;
        border: 1px solid var(--line);
        border-radius: var(--radius);
        background: var(--primary-lighter);
        color: var(--text);
        font: inherit;
        font-size: 12px;
        cursor: pointer;
    }
    .chip.active {
        border-color: var(--secondary);
        background: var(--secondary-opacity);
    }

    .song-table {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        min-height: 0;
    }
    .rows {
        flex: 1;
        overflow-y: auto;
    }
    .row {
        display: grid;
        grid-template-columns: minmax(0, 3fr) minmax(0, 2fr) 64px 72px;
        align-items: center;
        gap: 8px;
        padding: 3px 8px;
        border-radius: var(--radius);
        border: 1px solid transparent;
        cursor: pointer;
    }
    .row.head {
        cursor: default;
        font-size: 11px;
        font-weight: 700;
        text-transform: uppercase;
        color: var(--text-muted);
        border-bottom: 1px solid var(--line);
        border-radius: 0;
    }
    .row:not(.head):hover {
        background: var(--hover);
    }
    .row.active {
        background: var(--primary-lighter);
        border-color: var(--line-strong);
    }
    .center {
        display: flex;
        justify-content: center;
    }
    .author {
        font-size: 12px;
        color: var(--text-muted);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .chords {
        font-weight: 700;
    }
    .chords.yes {
        color: #4ade80;
    }
    .chords.no {
        color: #f87171;
    }
    .chords.unknown {
        color: var(--text-muted);
    }
    .sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
    }
    .entry-title {
        width: 100%;
        background: transparent;
        border: 0;
        color: var(--text);
        text-align: left;
        font: inherit;
        font-size: 13px;
        font-weight: 600;
        padding: 4px 0;
        cursor: pointer;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .preview {
        width: 44%;
        min-width: 240px;
        max-width: 460px;
        display: flex;
        flex-direction: column;
        border: 1px solid var(--line);
        border-radius: var(--radius);
        background: var(--primary-darker);
        overflow: hidden;
    }
    .preview-head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 8px;
        padding: 8px 10px;
        border-bottom: 1px solid var(--line);
    }
    .preview-meta {
        display: flex;
        flex-direction: column;
        min-width: 0;
        font-size: 13px;
    }
    .sub {
        font-size: 11px;
        color: var(--text-muted);
    }
    .preview-actions {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-shrink: 0;
    }
    .preview-body {
        flex: 1;
        overflow-y: auto;
        padding: 10px;
        display: flex;
        flex-direction: column;
        gap: 10px;
    }
    .slide-block {
        display: flex;
        flex-direction: column;
        gap: 2px;
    }
    .slide-group {
        font-size: 10.5px;
        font-weight: 700;
        text-transform: uppercase;
        color: var(--secondary);
    }
    .slide-line {
        margin: 0;
        font-size: 12.5px;
        line-height: 1.4;
        white-space: pre-wrap;
    }

    .chord-line,
    .slide-line.mono {
        font-family: monospace;
    }
    .chord-line {
        margin: 4px 0 0;
        font-size: 12px;
        font-weight: 700;
        color: var(--secondary);
        white-space: pre;
    }

    .btn {
        padding: 5px 10px;
        border: 1px solid var(--line);
        border-radius: var(--radius);
        background: var(--primary-lighter);
        color: var(--text);
        font: inherit;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
    }
    .btn.primary {
        background: var(--secondary);
        border-color: var(--secondary);
        color: var(--textInvert);
    }
    .btn.small {
        padding: 3px 8px;
        font-size: 11.5px;
    }
    .btn:disabled {
        opacity: 0.5;
        cursor: default;
    }

    .error {
        margin: 0;
        color: #fca5a5;
        font-size: 12px;
    }
    .status {
        margin: 0;
        color: var(--text-muted);
        font-size: 12px;
    }
    .empty {
        margin: 0;
        padding: 10px;
        color: var(--text-muted);
        font-size: 12.5px;
    }
</style>
