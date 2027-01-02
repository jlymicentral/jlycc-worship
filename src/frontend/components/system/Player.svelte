<script lang="ts">
    import { onDestroy } from "svelte"
    import { activeProject, activeShow, playerVideos, projects } from "../../stores"
    import Vimeo from "../drawer/player/Vimeo.svelte"
    import LocalVideo from "../drawer/player/LocalVideo.svelte"
    import { getPlayerFrameStyle } from "../drawer/player/playerHelper"
    import YouTube from "../drawer/player/YouTube.svelte"
    import { _show } from "../helpers/shows"
    import { videoSync } from "../media/video/videoSync"

    export let id: string
    export let outputId = ""
    export let preview = false
    export let mirror = false
    export let loop = false
    export let fit = ""
    export let fitPosition = "center"

    let boxWidth = 0
    let boxHeight = 0

    let data: { type: "youtube" | "vimeo"; id: string; name?: string; ratio?: number } | null = null
    $: if (!$playerVideos[id]) getProjectData()
    function getProjectData() {
        const showMedia = _show($activeShow?.id || "").get("media")?.[id]
        if ((showMedia as any)?.data) data = (showMedia as any).data
        else if (showMedia?.type === "youtube" || showMedia?.type === "vimeo") data = { type: showMedia.type, id: showMedia.id || showMedia.path || id, name: showMedia.name }
        else data = $projects[$activeProject || ""]?.shows.find((a) => (typeof $activeShow?.index === "number" ? a.index === $activeShow?.index : a.id === id))?.data || null
    }

    $: video = $playerVideos[id] || data

    // online or saved copy is picked once when a video starts: a download finishing must not swap a live player
    export let localOnly = false // a background: YouTube only plays from disk
    let source: { id: string; path: string } | null = null
    $: if (video && source?.id !== id) source = { id, path: ("localPath" in video && video.localPath) || "" }
    // a saved copy that is missing on this computer falls back to the online player
    let failedPath = ""
    $: localPath = source && source.path !== failedPath ? source.path : ""

    export let videoData = { muted: true, paused: false, loop: false, duration: 0 }
    export let videoTime = 0

    // TODO: looping Vimeo videos does not work!
    $: if (loop) videoData.loop = true

    let actualVideoTime = 0
    let lastLive: { time: number; at: number } | null = null

    let unsubscribe: (() => void) | null = null
    $: if (id && outputId) {
        unsubscribe?.()
        actualVideoTime = 0
        lastLive = null
        unsubscribe = videoSync(id, outputId, (data) => {
            if (!video) return

            if (data.currentTime !== undefined) {
                if (data.isLive) {
                    const now = performance.now()
                    if (lastLive) {
                        const expected = lastLive.time + (data.paused ? 0 : (now - lastLive.at) / 1000)
                        if (Math.abs(data.currentTime - expected) > 1.5) videoTime = data.currentTime
                    }
                    lastLive = { time: data.currentTime, at: now }
                } else if (Math.abs(actualVideoTime - data.currentTime) > (data.paused ? 0.5 : 2)) {
                    // update video time if significant difference
                    videoTime = data.currentTime
                }
            }

            if (videoData.loop !== data.loop) videoData.loop = data.loop
            if (videoData.paused !== data.paused) videoData.paused = data.paused
            if (videoData.muted !== data.muted) videoData.muted = data.muted
        })
    }

    onDestroy(() => {
        unsubscribe?.()
    })
</script>

<div class="box" bind:clientWidth={boxWidth} bind:clientHeight={boxHeight}>
    {#if localPath}
        {#key localPath}
            <LocalVideo path={localPath} {fit} {fitPosition} bind:videoData bind:videoTime bind:actualVideoTime {preview} {mirror} on:loaded on:ended on:failed={() => (failedPath = localPath)} />
        {/key}
    {:else}
        <div class="frame" style={getPlayerFrameStyle(fit, fitPosition, boxWidth, boxHeight, (video && "ratio" in video && video.ratio) || undefined)}>
            {#if video?.type === "youtube" && !localOnly}
                {#key video.id}
                    <YouTube id={video.id} bind:videoData bind:videoTime bind:actualVideoTime {preview} {mirror} on:loaded on:ended />
                {/key}
            {:else if video?.type === "vimeo"}
                {#key video.id}
                    <Vimeo id={video.id} bind:videoData bind:videoTime bind:actualVideoTime {preview} {mirror} on:loaded />
                {/key}
            {/if}
        </div>
    {/if}
</div>

<style>
    .box {
        position: relative;
        width: 100%;
        height: 100%;
        overflow: hidden;
    }

    .frame {
        position: absolute;
        width: 100%;
        height: 100%;
    }
</style>
