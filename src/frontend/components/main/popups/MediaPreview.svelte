<script lang="ts">
    import { onDestroy, onMount } from "svelte"
    import { activePopup, mediaDownloads, outLocked, outputs, playerVideos, popupData } from "../../../stores"
    import { translateText } from "../../../utils/language"
    import { downloadKey, downloads, saveOffline } from "../../drawer/player/saveOffline"
    import YouTubePlayer from "../../drawer/player/YouTubePlayer.svelte"
    import { encodeFilePath } from "../../helpers/media"
    import { getAllActiveOutputs } from "../../helpers/output"
    import Icon from "../../helpers/Icon.svelte"
    import MaterialButton from "../../inputs/MaterialButton.svelte"

    const { path, type, videoId, show } = $popupData

    let failed = false
    $: video = type === "player" ? $playerVideos[path] : undefined
    $: localPath = video?.localPath || ""
    let localFailed = false
    let onScreen = false
    let ytPlayer: any = null
    let videoElem: HTMLVideoElement | null = null
    let previewWrap: HTMLDivElement | null = null

    const isLive = getAllActiveOutputs().some((a) => !!(a.out?.background || a.out?.slide))
    const previewVolume = isLive ? 0.2 : 1

    $: if ($outputs) onScreen = getAllActiveOutputs().some((a) => (a.out?.background?.path || a.out?.background?.id) === path)

    function stopPlayback() {
        try {
            videoElem?.pause()
            if (videoElem) videoElem.currentTime = 0
        } catch {}
        try {
            ytPlayer?.stopVideo?.()
        } catch {}
    }

    function closePreview() {
        stopPlayback()
        activePopup.set(null)
    }

    function toggle() {
        stopPlayback()
        show()
        activePopup.set(null)
    }

    // an online video is downloaded first, then the same button puts the local copy on screen
    $: needsDownload = !!videoId && !!video && (!localPath || localFailed) && !onScreen
    $: key = video ? downloadKey(video) : ""
    $: downloading = $downloads[key]?.status === "downloading"
    async function download() {
        await saveOffline(path)
        localFailed = false
    }

    function onYtReady(e: CustomEvent) {
        ytPlayer = e.detail?.target || null
        try {
            ytPlayer?.setVolume?.(Math.round(previewVolume * 100))
        } catch {}
    }

    function onWindowKeydown(e: KeyboardEvent) {
        if (e.key !== "Escape") return
        e.preventDefault()
        e.stopImmediatePropagation()
        closePreview()
    }

    // If focus enters a cross-origin YouTube iframe, return focus to the wrapper shortly after so Esc keeps working.
    function onWindowBlur() {
        setTimeout(() => {
            if (document.activeElement?.tagName === "IFRAME" && previewWrap?.contains(document.activeElement)) {
                previewWrap.focus()
            }
        }, 0)
    }

    onMount(() => {
        if (videoElem) videoElem.volume = previewVolume
        window.addEventListener("keydown", onWindowKeydown, true)
        window.addEventListener("blur", onWindowBlur)
    })

    onDestroy(() => {
        stopPlayback()
        window.removeEventListener("keydown", onWindowKeydown, true)
        window.removeEventListener("blur", onWindowBlur)
    })
</script>

<div class="preview-wrap" tabindex="-1" bind:this={previewWrap} data-testid="media-preview-overlay">
    {#if failed}
        <p role="alert">This file could not be played.</p>
    {:else if localPath && !localFailed}
        <!-- svelte-ignore a11y-media-has-caption -->
        <video bind:this={videoElem} src={encodeFilePath(localPath)} controls autoplay loop playsinline on:loadedmetadata={(e) => (e.currentTarget.volume = previewVolume)} on:error={() => (localFailed = true)} />
    {:else if type === "player" && videoId}
        <div class="yt-wrap">
            <YouTubePlayer class="yt" {videoId} options={{ playerVars: { autoplay: 1, rel: 0, fs: 0 } }} on:ready={onYtReady} on:error={() => (failed = true)} />
        </div>
    {:else if type === "video"}
        <!-- svelte-ignore a11y-media-has-caption -->
        <video bind:this={videoElem} src={encodeFilePath(path)} controls autoplay loop playsinline on:error={() => (failed = true)} />
    {:else}
        <img src={encodeFilePath(path)} alt={$popupData.popupTitle} on:error={() => (failed = true)} />
    {/if}
</div>

<MaterialButton variant="contained" style="margin-top: 15px;" disabled={needsDownload ? downloading : $outLocked} on:click={needsDownload ? download : toggle}>
    {#if needsDownload}
        <Icon id="download" white />
        {downloading ? `Downloading… ${$mediaDownloads.get(key)?.progress || 0}%` : "Download"}
    {:else}
        {onScreen ? translateText("clear.general") : $popupData.showLabel || "Show on screen"}
    {/if}
</MaterialButton>

<style>
    .preview-wrap {
        outline: none;
    }
    .yt-wrap {
        width: min(72vw, 960px);
        aspect-ratio: 16 / 9;
        background: #000;
    }
    .yt-wrap :global(.yt),
    .yt-wrap :global(iframe) {
        width: 100%;
        height: 100%;
    }
    video,
    img {
        width: 100%;
        max-height: 60vh;
        object-fit: contain;
        background: #000;
    }
</style>
