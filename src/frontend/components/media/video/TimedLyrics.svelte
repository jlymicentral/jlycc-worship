<script lang="ts">
    // Lyrics over a playing video. Reads the video's own clock, so seek and pause stay in step.
    import { onDestroy } from "svelte"
    import { media, videoMarkers } from "../../../stores"
    import { SONG_STYLE } from "../../../show/twoLines"
    import { lyricsAt } from "./timedLyrics"

    export let path: string
    export let video: HTMLVideoElement | null = null
    export let videoTime = 0

    let text = ""
    function tick() {
        text = $media[path]?.lyricsOff ? "" : lyricsAt($videoMarkers[path], video?.currentTime ?? videoTime)
    }
    // a timer, not animation frames: those stop in a covered or hidden window
    const clock = setInterval(tick, 100)
    onDestroy(() => clearInterval(clock))
</script>

{#if text}
    <div class="timedLyrics">
        <!-- long cues shrink so they stay about two lines -->
        <p style="{SONG_STYLE}font-size: {text.length > 90 ? 3.4 : 4.8}cqw;">{text}</p>
    </div>
{/if}

<style>
    .timedLyrics {
        position: absolute;
        inset: 0;
        container-type: size;
        display: flex;
        align-items: flex-end;
        justify-content: center;
        pointer-events: none;
        z-index: 1;
    }
    p {
        max-width: 92%;
        margin: 0 0 6cqh;
        line-height: 1.25;
        text-align: center;
        white-space: pre-line;
        text-wrap: balance;
        word-break: normal;
        overflow-wrap: normal;
        hyphens: manual;
    }
</style>
