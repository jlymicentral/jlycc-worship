<script context="module" lang="ts">
    import type { OnlineSongEntry } from "../../../types/OnlineSong"

    // Cache parsed folder entries across tab switches until Refresh / Change link / Remove
    const folderListCache = new Map<string, OnlineSongEntry[]>()
</script>

<script lang="ts">
    import { onDestroy, onMount } from "svelte"
    import { uid } from "uid"
    import type { OnlineSongPreview } from "../../../types/OnlineSong"
    import { Main } from "../../../types/IPC/Main"
    import { requestMain } from "../../IPC/main"
    import { importShow } from "../../converters/importHelpers"
    import { categories, shows, special } from "../../stores"
    import { newToast } from "../../utils/common"
    import { localSongTitleKeys } from "../../utils/songs"
    import { normalizeTitleKey } from "../../utils/ytSongLyrics"
    import LocalSavedBadge from "../helpers/LocalSavedBadge.svelte"

    export let searchValue = ""

    let folderInput = ""
    let editingLink = false
    let loadingList = false
    let listError = ""
    let songs: OnlineSongEntry[] = []
    let loadedUrl = ""

    let selected: OnlineSongEntry | null = null
    let previewLoading = false
    let previewError = ""
    let previewCache: Record<string, { id: string; show: Record<string, any>; preview: OnlineSongPreview }> = {}

    let downloadingId = ""
    let downloadingAll = false
    let stopRequested = false
    let batchDone = 0
    let batchTotal = 0
    let batchSkipped = 0
    let batchFailed = 0
    let statusMessage = ""

    $: savedUrl = String($special?.onlineSongsUrl || "").trim()
    $: if (savedUrl && savedUrl !== loadedUrl && !loadingList && !editingLink) {
        void loadFolder(savedUrl)
    }

    $: existingTitles = localSongTitleKeys($shows, $categories)

    $: query = searchValue.trim().toLowerCase()
    $: filtered = query ? songs.filter((s) => s.name.toLowerCase().includes(query)) : songs
    $: missingSongs = songs.filter((s) => !isAlreadyInSongs(s.name, existingTitles))
    $: activePreview = selected ? previewCache[selected.id]?.preview || null : null

    function isAlreadyInSongs(name: string, titles: Set<string> = existingTitles): boolean {
        const key = normalizeTitleKey(name)
        return Boolean(key && titles.has(key))
    }

    onMount(() => {
        if (savedUrl) {
            folderInput = savedUrl
            void loadFolder(savedUrl)
        }
    })

    onDestroy(() => {
        stopRequested = true
        downloadingAll = false
    })

    async function loadFolder(url: string, force = false) {
        const trimmed = url.trim()
        if (!trimmed) return
        if (!force && folderListCache.has(trimmed)) {
            songs = folderListCache.get(trimmed) || []
            loadedUrl = trimmed
            editingLink = false
            listError = ""
            return
        }
        loadingList = true
        listError = ""
        statusMessage = ""
        const res = await requestMain(Main.ONLINE_SONGS_LIST, { url: trimmed }, undefined, 30000)
        loadingList = false

        if (!res) {
            listError = "Timed out while loading the Google Drive folder. Please try again."
            return
        }
        if (res.error && (!res.songs || !res.songs.length)) {
            listError = res.error
            songs = []
            return
        }

        songs = res.songs || []
        folderListCache.set(trimmed, songs)
        loadedUrl = trimmed
        editingLink = false
        special.update((a) => ({ ...a, onlineSongsUrl: trimmed }))
    }

    async function saveLink() {
        const trimmed = folderInput.trim()
        if (!trimmed) return
        folderListCache.delete(trimmed)
        await loadFolder(trimmed, true)
    }

    function startChangeLink() {
        folderInput = savedUrl
        editingLink = true
        listError = ""
    }

    function removeLink() {
        stopRequested = true
        downloadingAll = false
        if (savedUrl) folderListCache.delete(savedUrl)
        special.update((a) => {
            const next = { ...a }
            delete next.onlineSongsUrl
            return next
        })
        folderInput = ""
        loadedUrl = ""
        songs = []
        selected = null
        previewCache = {}
        listError = ""
        statusMessage = ""
        editingLink = false
    }

    async function fetchEntry(entry: OnlineSongEntry) {
        if (previewCache[entry.id]) return { ok: true as const, data: previewCache[entry.id] }
        const res = await requestMain(Main.ONLINE_SONG_FETCH, { fileId: entry.id, name: entry.name }, undefined, 30000)
        if (!res || res.error || !res.show || !res.preview) {
            return { ok: false as const, error: res?.error || "Could not load song from Google Drive." }
        }
        const cached = { id: res.id || uid(), show: res.show, preview: res.preview }
        previewCache = { ...previewCache, [entry.id]: cached }
        return { ok: true as const, data: cached }
    }

    async function openPreview(entry: OnlineSongEntry) {
        selected = entry
        previewError = ""
        if (previewCache[entry.id]) {
            previewLoading = false
            return
        }
        previewLoading = true
        const fetched = await fetchEntry(entry)
        if (selected?.id !== entry.id) return
        previewLoading = false
        if (!fetched.ok) previewError = fetched.error
    }

    async function downloadOne(entry: OnlineSongEntry, suppressToast = false): Promise<"imported" | "skipped" | "failed"> {
        if (isAlreadyInSongs(entry.name)) return "skipped"
        downloadingId = entry.id
        try {
            const fetched = await fetchEntry(entry)
            if (!fetched.ok) {
                if (!suppressToast) statusMessage = `${entry.name}: ${fetched.error}`
                return "failed"
            }
            // Re-check right before import to never overwrite an existing song of the same name
            if (isAlreadyInSongs(entry.name) || isAlreadyInSongs(fetched.data.show.name || "")) return "skipped"
            const safeId = $shows[fetched.data.id] ? uid() : fetched.data.id
            await importShow([{ content: JSON.stringify([safeId, fetched.data.show]), name: entry.fileName }], { suppressFinishedToast: suppressToast })
            if (!suppressToast) {
                statusMessage = `Added "${entry.name}" to Songs.`
                newToast(`Added "${entry.name}" to Songs`)
            }
            return "imported"
        } catch {
            if (!suppressToast) statusMessage = `${entry.name}: Failed to import song.`
            return "failed"
        } finally {
            if (downloadingId === entry.id) downloadingId = ""
        }
    }

    async function downloadAll() {
        const targets = missingSongs
        if (!targets.length || downloadingAll) return
        downloadingAll = true
        stopRequested = false
        batchDone = 0
        batchTotal = targets.length
        batchSkipped = 0
        batchFailed = 0
        statusMessage = ""

        let imported = 0
        for (const entry of targets) {
            if (stopRequested) break
            const outcome = await downloadOne(entry, true)
            if (outcome === "imported") imported++
            else if (outcome === "skipped") batchSkipped++
            else batchFailed++
            batchDone++
        }

        const stopped = stopRequested
        downloadingAll = false
        stopRequested = false
        const summary = `${stopped ? "Stopped" : "Done"}: ${imported} added, ${batchSkipped} already in Songs, ${batchFailed} failed.`
        statusMessage = summary
        newToast(summary)
    }

    function stopDownloadAll() {
        stopRequested = true
    }
</script>

<div class="online-songs" data-testid="online-songs-view">
    {#if !savedUrl || editingLink}
        <form class="link-form" on:submit|preventDefault={saveLink}>
            <label for="online-songs-folder-url" class="field-label">Public Google Drive folder link (.show songs)</label>
            <div class="link-row">
                <input
                    id="online-songs-folder-url"
                    type="url"
                    class="link-input"
                    bind:value={folderInput}
                    placeholder="https://drive.google.com/drive/folders/..."
                    aria-label="Google Drive folder link"
                    disabled={loadingList}
                />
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
            <span class="summary" role="status">
                {filtered.length}{query ? ` / ${songs.length}` : ""} online songs
                {#if songs.length && missingSongs.length === 0}· All in Songs{/if}
            </span>
            <div class="toolbar-actions">
                {#if downloadingAll}
                    <span class="batch-status" role="status">
                        Downloading {batchDone}/{batchTotal}
                        {#if batchFailed}· {batchFailed} failed{/if}
                    </span>
                    <button type="button" class="btn danger" on:click={stopDownloadAll}>Stop</button>
                {:else}
                    {#if missingSongs.length}
                        <button type="button" class="btn primary" on:click={downloadAll}>Download all ({missingSongs.length})</button>
                    {/if}
                    <button type="button" class="btn" on:click={() => loadFolder(savedUrl, true)} disabled={loadingList}>
                        {loadingList ? "Refreshing..." : "Refresh"}
                    </button>
                    <button type="button" class="btn" on:click={startChangeLink}>Change link</button>
                    <button type="button" class="btn" on:click={removeLink}>Remove</button>
                {/if}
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
            <div class="song-list" role="list" aria-label="Online songs">
                {#if loadingList && !songs.length}
                    <p class="empty">Loading song list from Google Drive...</p>
                {:else}
                    {#each filtered as entry (entry.id)}
                        {@const inSongs = isAlreadyInSongs(entry.name, existingTitles)}
                        <div class="entry" class:active={selected?.id === entry.id} role="listitem">
                            <button
                                type="button"
                                class="entry-title"
                                aria-label="Preview lyrics for {entry.name}"
                                on:click={() => openPreview(entry)}
                            >
                                {entry.name}
                            </button>
                            <LocalSavedBadge
                                state={inSongs ? "local" : downloadingId === entry.id ? "downloading" : "cloud"}
                                downloadLabel="Download {entry.name}"
                                localText="Already in Songs"
                                disabled={downloadingAll}
                                on:download={() => downloadOne(entry)}
                            />
                        </div>
                    {:else}
                        <p class="empty">{query ? `No online songs matched "${searchValue.trim()}".` : "No .show songs found in this folder."}</p>
                    {/each}
                {/if}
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
                            <LocalSavedBadge
                                state={isAlreadyInSongs(selected.name, existingTitles) ? "local" : downloadingId === selected.id ? "downloading" : "cloud"}
                                downloadLabel="Download {selected.name}"
                                localText="Already in Songs"
                                disabled={downloadingAll}
                                on:download={() => selected && downloadOne(selected)}
                            />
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
                                    {#each slide.lines as line}
                                        <p class="slide-line">{line}</p>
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
    .summary,
    .batch-status {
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

    .song-list {
        flex: 1;
        min-width: 0;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 2px;
    }

    .entry {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 4px 8px;
        border-radius: var(--radius);
        border: 1px solid transparent;
    }
    .entry:hover {
        background: var(--hover);
    }
    .entry.active {
        background: var(--primary-lighter);
        border-color: var(--line-strong);
    }
    .entry-title {
        flex: 1;
        min-width: 0;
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
    .btn.danger {
        background: rgba(239, 68, 68, 0.2);
        border-color: rgba(239, 68, 68, 0.6);
        color: #fca5a5;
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
