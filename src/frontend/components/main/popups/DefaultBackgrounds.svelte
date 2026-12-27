<script lang="ts">
    import { get } from "svelte/store"
    import { onDestroy, onMount } from "svelte"
    import type { DefaultBackground } from "../../../../types/DefaultBackground"
    import { Main } from "../../../../types/IPC/Main"
    import { requestMain } from "../../../IPC/main"
    import { activePopup, media, mediaDownloads, mediaFolders, outLocked, styles } from "../../../stores"
    import { addDrawerFolder } from "../../helpers/dropActions"
    import { getMediaStyle } from "../../helpers/media"
    import { getFirstActiveOutput, setOutput } from "../../helpers/output"
    import MaterialButton from "../../inputs/MaterialButton.svelte"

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

    onMount(async () => {
        const list = await requestMain(Main.BACKGROUNDS)
        items = list?.items || []
        folder = list?.folder || ""
        loading = false
        if (!items.length) error = "The background list could not be read."
    })
    onDestroy(() => {
        downloadingAll = false
        closePreview()
    })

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
        if (!Object.values(get(mediaFolders)).some((a) => a.path === folder)) addDrawerFolder({ path: folder }, "media")
    }

    async function download(item: DefaultBackground) {
        error = ""
        busy = { ...busy, [item.id]: true }
        const result = await requestMain(Main.BACKGROUND_DOWNLOAD, { id: item.id })
        busy = { ...busy, [item.id]: false }

        if (!result?.path) {
            error = `${item.name}: ${result?.error || "Download failed. Please retry."}`
            return false
        }

        items = items.map((a) => (a.id === item.id ? { ...a, path: result.path } : a))
        register(result.path)
        return true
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

<div class="bar">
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
                    src={driveStreamUrl(previewItem.drive)}
                    muted
                    loop
                    autoplay
                    playsinline
                    on:playing={() => (previewLoading = false)}
                    on:error={() => {
                        previewLoading = false
                        previewError = "Could not stream preview from Google Drive. Check your internet connection or try again later."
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
        {#each items as item (item.id)}
            {@const progress = $mediaDownloads.get(`background:${item.id}`)}
            <figure class:previewing={previewItem?.id === item.id}>
                <button type="button" class="thumb-btn" on:click={() => openPreview(item)} title="Click to preview loop (muted)">
                    <img src="./backgrounds/{item.id}.jpg" alt={item.name} loading="lazy" />
                </button>
                <div class="caption">
                    <span class="name" title={item.name}>{item.name}</span>
                    <span class="author" title={`by ${item.author} · ${item.license}`}>by {item.author} · {item.license}</span>
                </div>
                {#if item.path}
                    <MaterialButton variant="contained" small on:click={() => use(item)} disabled={$outLocked}>Use as background</MaterialButton>
                {:else if busy[item.id] || progress?.status === "downloading"}
                    <p class="progress" role="status">Downloading {percent(progress)}%</p>
                {:else}
                    <MaterialButton variant="outlined" small on:click={() => download(item)} disabled={downloadingAll}>Download ({size(item.size)})</MaterialButton>
                {/if}
            </figure>
        {/each}
    </div>
{/if}

<style>
    .bar {
        display: flex;
        gap: 10px;
        justify-content: flex-end;
        margin-bottom: 10px;
    }

    .grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
        gap: 12px;
        width: min(900px, 80vw);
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
        width: min(900px, 80vw);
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

    img {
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
        width: min(900px, 80vw);
        user-select: text;
        overflow-wrap: anywhere;
    }
    .credits li {
        margin: 4px 0 4px 16px;
    }
</style>
