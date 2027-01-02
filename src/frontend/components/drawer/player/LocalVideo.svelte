<script lang="ts">
    // the saved copy of an online video, driven by the same state as the online player
    import { createEventDispatcher } from "svelte"
    import { currentWindow } from "../../../stores"
    import { encodeFilePath } from "../../helpers/media"

    export let path: string
    export let fit = ""
    export let fitPosition = "center"
    export let videoData = { paused: false, muted: true, loop: false, duration: 0 }
    export let videoTime = 0
    export let actualVideoTime = 0
    export let preview = false
    export let mirror = false

    const dispatch = createEventDispatcher()
    let video: HTMLVideoElement | null = null

    $: muted = preview || mirror || $currentWindow !== "output" ? true : !!videoData.muted
    $: if (video) {
        if (videoData.paused) video.pause()
        else video.play().catch(() => {})
    }
    $: seek(videoTime)
    function seek(time: number) {
        if (video && Math.abs(video.currentTime - time) > 2) video.currentTime = time
    }

    function timeUpdate() {
        if (!video) return
        actualVideoTime = video.currentTime
        if (!preview) return
        videoTime = video.currentTime
        videoData.duration = video.duration || 0
    }
</script>

<!-- svelte-ignore a11y-media-has-caption -->
<video bind:this={video} src={encodeFilePath(path)} autoplay playsinline {muted} loop={videoData.loop} style="width: 100%;height: 100%;object-fit: {fit === 'cover' || fit === 'fill' ? fit : 'contain'};object-position: {fit === 'cover' ? fitPosition : 'center'};" on:loadeddata={() => dispatch("loaded", true)} on:timeupdate={timeUpdate} on:ended={() => dispatch("ended", true)} on:error={() => dispatch("failed")} />
