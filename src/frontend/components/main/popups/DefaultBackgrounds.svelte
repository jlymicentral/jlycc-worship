<script lang="ts" context="module">
    import { writable } from "svelte/store"

    // the Media tab drops a removed background from its grid right away
    export const removedBackground = writable("")
</script>

<script lang="ts">
    import { get } from "svelte/store"
    import { onDestroy, onMount, tick } from "svelte"
    import type { DefaultBackground } from "../../../../types/DefaultBackground"
    import { Main } from "../../../../types/IPC/Main"
    import { requestMain } from "../../../IPC/main"
    import { activePopup, drawerTabsData, media, mediaDownloads, mediaFolders, outLocked, outputs, styles } from "../../../stores"
    import { newToast } from "../../../utils/common"
    import { confirmCustom } from "../../../utils/popup"
    import { VIDEO_CATEGORIES, videoCategory } from "../../../utils/videoCategory"
    import { addDrawerFolder } from "../../helpers/dropActions"
    import { encodeFilePath, getMediaStyle } from "../../helpers/media"
    import { getFirstActiveOutput, setOutput } from "../../helpers/output"
    import LocalSavedBadge from "../../helpers/LocalSavedBadge.svelte"
    import MaterialButton from "../../inputs/MaterialButton.svelte"

    export let searchValue = ""

    let items: DefaultBackground[] = []
    let folder = ""
    let loading = true
    let error = ""
    let credits = false
    let busy: { [id: string]: boolean } = {}
    let downloadingAll = false
    let previewItem: DefaultBackground | null = null
    let previewLoading = false
    let previewError = ""
    let hovered = ""
    let category = ""

    const driveStreamUrl = (driveId: string) => `https://drive.usercontent.google.com/download?id=${encodeURIComponent(driveId)}&export=download&confirm=t`

    function openPreview(item: DefaultBackground) {
        if (previewItem?.id === item.id) return
        previewItem = item
        previewLoading = true
        previewError = ""
    }

    function closePreview() {
        previewItem = null
        previewLoading = false
        previewError = ""
    }

    async function loadList() {
        const list = await requestMain(Main.BACKGROUNDS)
        items = list?.items || []
        folder = list?.folder || ""
        loading = false
        if (!items.length) error = "The background list could not be read."
    }

    onMount(() => {
        void loadList()
        const onFocus = () => {
            if (!downloadingAll) void loadList()
        }
        window.addEventListener("focus", onFocus)
        return () => window.removeEventListener("focus", onFocus)
    })
    onDestroy(() => {
        downloadingAll = false
        closePreview()
    })

    $: query = searchValue.trim().toLowerCase()
    $: categoryOf = new Map(items.map((a) => [a.id, videoCategory(a.name)]))
    $: categoryCounts = VIDEO_CATEGORIES.map((name) => ({ name, count: items.filter((a) => categoryOf.get(a.id) === name).length })).filter((c) => c.count)
    $: visibleItems = items.filter((a) => (!query || a.name.toLowerCase().includes(query) || a.author.toLowerCase().includes(query)) && (!category || categoryOf.get(a.id) === category))
    $: missing = items.filter((a) => !a.path)
    $: missingSize = size(missing.reduce((sum, a) => sum + a.size, 0))

    function size(bytes: number) {
        return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`
    }

    function percent(download: { progress: number; total: number } | undefined) {
        return download ? Math.floor((download.progress / download.total) * 100) : 0
    }

    // shown in the Media tab too, where a click plays it looping and muted
    function register(path: string) {
        media.update((a) => ({ ...a, [path]: { ...a[path], videoType: "background" } }))
        if (!Object.values(get(mediaFolders)).some((a) => a.path === folder)) {
            const prevSubTab = get(drawerTabsData).media?.activeSubTab
            addDrawerFolder({ path: folder }, "media")
            // stay on the Media grid instead of jumping into the newly added folder
            drawerTabsData.update((a) => {
                if (a.media) a.media.activeSubTab = prevSubTab || "all"
                return a
            })
        }
    }

    async function download(item: DefaultBackground) {
        error = ""
        busy = { ...busy, [item.id]: true }
        const result = await requestMain(Main.BACKGROUND_DOWNLOAD, { id: item.id })
        busy = { ...busy, [item.id]: false }

        if (!result?.path) {
            error = `${item.name}: ${!navigator.onLine ? "No internet. Connect to download it. Downloaded backgrounds still work." : result?.error || "Download failed. Please retry."}`
            // the message at the top can be scrolled out of view
            newToast(error)
            return false
        }

        items = items.map((a) => (a.id === item.id ? { ...a, path: result.path } : a))
        register(result.path)
        return true
    }

    const onOutput = (path: string) => Object.values($outputs).some((a) => a.out?.background?.path === path)

    async function remove(item: DefaultBackground) {
        const path = item.path
        if (!path) return
        const inUse = () => {
            if (!onOutput(path)) return false
            newToast("This background is on an output. Clear it first.")
            return true
        }
        if (inUse() || !(await confirmCustom(`Remove "${item.name}" from this computer? You can download it again.`))) return
        // it can have been shown while the question was open
        if (inUse()) return

        // let go of the file before it is deleted
        if (previewItem?.id === item.id) closePreview()
        hovered = ""
        await tick()

        const result = await requestMain(Main.BACKGROUND_REMOVE, { id: item.id })
        if (!result || result.error) return newToast(result?.error || "Could not remove the background.")

        items = items.map((a) => (a.id === item.id ? { ...a, path: undefined } : a))
        removedBackground.set(path)
    }

    async function downloadAll() {
        downloadingAll = true
        for (const item of missing) {
            if (!downloadingAll || !(await download(item))) break
        }
        downloadingAll = false
    }

    function use(item: DefaultBackground) {
        if (!item.path || $outLocked) return

        register(item.path)
        const mediaStyle = getMediaStyle($media[item.path], $styles[getFirstActiveOutput()?.style || ""])
        setOutput("background", { path: item.path, ...mediaStyle, type: "video", loop: true, muted: true })
        activePopup.set(null)
    }
</script>

<div class="defaults-wrap" data-testid="default-backgrounds">
    <div class="bar">
        <div class="chips" role="tablist" aria-label="Background categories">
            {#each [{ name: "", count: items.length }, ...categoryCounts] as c (c.name)}
                <button type="button" role="tab" class="chip" data-bg-category={c.name || "all"} aria-selected={category === c.name} class:active={category === c.name} on:click={() => (category = c.name)}>{c.name || "All"} ({c.count})</button>
            {/each}
        </div>
        <div class="bar-actions">
            {#if !credits}
                {#if downloadingAll}
                    <MaterialButton variant="outlined" on:click={() => (downloadingAll = false)}>Stop after this one</MaterialButton>
                {:else if missing.length}
                    <MaterialButton variant="outlined" on:click={downloadAll}>Download all ({missing.length}, {missingSize})</MaterialButton>
                {/if}
            {/if}
            <MaterialButton
                variant="outlined"
                on:click={() => {
                    credits = !credits
                    if (credits) closePreview()
                }}>{credits ? "Back to backgrounds" : "Credits"}</MaterialButton
            >
        </div>
    </div>

    {#if error}<p class="error" role="alert">{error}</p>{/if}
    {#if loading}<p>Loading...</p>{/if}

    {#if !credits && previewItem}
        <div class="preview-box" data-testid="bg-preview" aria-label="Loop preview">
            <div class="preview-head">
                <span class="name" title={previewItem.name}>Preview: {previewItem.name}</span>
                <MaterialButton variant="outlined" small on:click={closePreview}>Close preview</MaterialButton>
            </div>
            {#if previewError}
                <p class="error" role="alert">{previewError}</p>
            {:else}
                {#key previewItem.id}
                    <video
                        class="preview-video"
                        src={previewItem.path ? encodeFilePath(previewItem.path) : driveStreamUrl(previewItem.drive)}
                        muted
                        loop
                        autoplay
                        playsinline
                        on:playing={() => (previewLoading = false)}
                        on:error={() => {
                            previewLoading = false
                            previewError = previewItem?.path ? "Could not play the downloaded preview file." : "Could not stream preview from Google Drive. Check your internet connection or try again later."
                        }}
                    />
                {/key}
                {#if previewLoading}<p class="progress" role="status">Streaming preview...</p>{/if}
            {/if}
        </div>
    {/if}

    {#if credits}
        <p>These videos are shared on YouTube under Creative Commons Attribution (CC BY): https://creativecommons.org/licenses/by/3.0/</p>
        <ul class="credits">
            {#each items as item (item.id)}
                <li>{item.name} — by {item.author}, {item.license}, {item.source}</li>
            {/each}
        </ul>
    {:else}
        <div class="grid">
            {#each visibleItems as item (item.id)}
                {@const progress = $mediaDownloads.get(`background:${item.id}`)}
                {@const isDownloading = Boolean(busy[item.id] || progress?.status === "downloading")}
                {@const syncState = isDownloading ? "downloading" : "cloud"}
                <figure class:previewing={previewItem?.id === item.id}>
                    <div class="thumb-wrap">
                        <button type="button" class="thumb-btn" aria-label="Preview {item.name}" on:click={() => openPreview(item)} title={item.name} on:mouseenter={() => (hovered = item.id)} on:mouseleave={() => (hovered = "")}>
                            {#if hovered === item.id}
                                <video src={item.path ? encodeFilePath(item.path) : driveStreamUrl(item.drive)} poster="./backgrounds/{item.id}.jpg" muted loop autoplay playsinline />
                            {:else}
                                <img src="./backgrounds/{item.id}.jpg" alt={item.name} loading="lazy" />
                            {/if}
                        </button>
                        <LocalSavedBadge state={item.path ? "local" : syncState} progress={isDownloading ? percent(progress) : null} downloadLabel="Download ({size(item.size)})" overlay disabled={downloadingAll} on:download={() => download(item)} />
                    </div>
                    <div class="caption">
                        <span class="author" title={`by ${item.author} · ${item.license}`}>by {item.author} · {item.license}</span>
                        <span class="author">{size(item.size)} · {item.path ? "On this computer" : "Not downloaded"}</span>
                    </div>
                    {#if item.path}
                        <MaterialButton variant="contained" small on:click={() => use(item)} disabled={$outLocked}>Use as background</MaterialButton>
                        <MaterialButton variant="outlined" small on:click={() => remove(item)}>Remove from this computer</MaterialButton>
                    {/if}
                </figure>
            {/each}
        </div>
    {/if}
</div>

<style>
    .bar {
        display: flex;
        align-items: center;
        gap: 10px;
        justify-content: space-between;
        margin-bottom: 10px;
        flex-wrap: wrap;
    }

    .chips {
        display: flex;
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

    .bar-actions {
        display: flex;
        gap: 8px;
        align-items: center;
        flex-wrap: wrap;
    }

    .grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(175px, 1fr));
        gap: 12px;
    }

    figure {
        display: flex;
        flex-direction: column;
        gap: 4px;
        margin: 0;
        min-width: 0;
    }

    figure.previewing .thumb-btn {
        outline: 2px solid var(--secondary);
    }

    .thumb-wrap {
        position: relative;
        width: 100%;
    }

    .thumb-btn {
        display: block;
        width: 100%;
        padding: 0;
        border: 0;
        background: transparent;
        cursor: pointer;
        border-radius: 4px;
        overflow: hidden;
    }

    .preview-box {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 10px;
        margin-bottom: 12px;
        background: var(--primary-darker);
        border: 1px solid var(--primary-lighter);
        border-radius: 6px;
    }

    .preview-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
    }

    .preview-video {
        width: min(480px, 100%);
        aspect-ratio: 16 / 9;
        background: #000;
        border-radius: 4px;
        align-self: center;
    }

    img,
    .thumb-btn video {
        display: block;
        width: 100%;
        aspect-ratio: 16 / 9;
        object-fit: cover;
        background: var(--primary-darkest);
        border-radius: 4px;
    }

    .caption {
        display: flex;
        flex-direction: column;
        min-width: 0;
    }

    .name,
    .author {
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .author {
        font-size: 0.8em;
        opacity: 0.7;
    }

    .progress {
        text-align: center;
        padding: 6px;
    }

    .error {
        color: #ff8080;
        margin-bottom: 8px;
    }

    .credits {
        user-select: text;
        overflow-wrap: anywhere;
    }
    .credits li {
        margin: 4px 0 4px 16px;
    }
</style>
