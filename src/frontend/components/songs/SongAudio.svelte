<script lang="ts">
    import { createEventDispatcher } from "svelte"
    import { encodeFilePath } from "../helpers/media"
    import MediaPicker from "../inputs/MediaPicker.svelte"
    import { liveAudio } from "./liveAudio"

    export let audio: { path: string; name: string } | null | undefined = null
    export let editable = false
    const dispatch = createEventDispatcher<{ change: { path: string; name: string } | null }>()

    let failed = ""
    $: path = audio?.path || ""

    // one player per file: leaving the song or closing the popup stops it
    function player(node: HTMLAudioElement) {
        const stop = liveAudio(node)
        return { destroy: stop }
    }
    function picked(file: string) {
        if (!/\.(mp3|m4a|wav)$/i.test(file)) return
        dispatch("change", { path: file, name: file.split(/[\\/]/).pop() || file })
    }
</script>

{#if editable || path}
    <div class="song-audio" data-testid="song-audio">
        <span>Reference audio{audio?.name ? `: ${audio.name}` : ""}</span>
        {#if path}
            {#key path}
                <audio controls controlslist="nodownload noplaybackrate" preload="metadata" src={encodeFilePath(path)} use:player on:error={() => (failed = path)} />
            {/key}
            {#if failed === path}<span class="error" role="alert">This file cannot be played. Is it still there?</span>{/if}
        {/if}
        {#if editable}
            <MediaPicker id="song-audio" title="Choose an mp3, m4a or wav file" filter={{ name: "Audio", extensions: ["mp3", "m4a", "wav"] }} on:picked={(e) => picked(e.detail)}>
                {path ? "Change audio" : "Attach audio"}
            </MediaPicker>
            {#if path}<button type="button" on:click={() => dispatch("change", null)}>Remove</button>{/if}
        {/if}
    </div>
{/if}

<style>
    .song-audio {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        font-size: 12px;
    }
    audio {
        height: 30px;
        max-width: 320px;
    }
    button {
        padding: 3px 10px;
        border: 1px solid var(--line);
        border-radius: 4px;
        background: var(--primary-lighter);
        color: var(--text);
        cursor: pointer;
    }
    .error {
        color: #fca5a5;
    }
</style>
