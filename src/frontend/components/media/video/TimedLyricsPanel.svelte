<script lang="ts">
    import { Main } from "../../../../types/IPC/Main"
    import { requestMain } from "../../../IPC/main"
    import { media, videoMarkers } from "../../../stores"
    import MediaPicker from "../../inputs/MediaPicker.svelte"
    import { editLine, formatTime, isLine, lyricLines, nudge, parseTimedText, replaceLines, shiftLines, tapLine, type Marker } from "./timedLyrics"

    export let path: string
    export let getTime: () => number
    export let seek: (time: number) => void
    export let play: () => void

    $: markers = ($videoMarkers[path] || []) as Marker[]
    $: hasLines = markers.some(isLine)
    $: shown = !$media[path]?.lyricsOff

    let pasted = ""
    let queue: string[] = []
    let done = 0
    let message = ""
    $: tapping = done < queue.length

    function save(next: Marker[]) {
        videoMarkers.update((a) => ({ ...a, [path]: next }))
    }

    function toggle() {
        media.update((a) => ({ ...a, [path]: { ...a[path], lyricsOff: shown } }))
    }

    function startTapping() {
        queue = lyricLines(pasted)
        done = 0
        if (!queue.length) return
        save(replaceLines(markers, []))
        play()
    }

    // capture: Space must not also reach the live controls while tapping
    function keydown(e: KeyboardEvent) {
        if (!tapping || (e.key !== " " && e.key !== "Escape")) return
        e.preventDefault()
        e.stopPropagation()
        if (e.repeat) return
        if (e.key === "Escape") queue = []
        else {
            save(tapLine(markers, getTime(), queue[done]))
            done++
        }
    }

    async function picked(file: string) {
        const content = (await requestMain(Main.READ_FILE, { path: file }))?.content || ""
        const lines = parseTimedText(content)
        message = lines.length ? `${lines.length} lines imported.` : "No timed lines found in that file."
        if (lines.length) save(replaceLines(markers, lines))
    }
</script>

<svelte:window on:keydown|capture={keydown} />

<div class="panel" data-testid="timed-lyrics">
    <label class="show"><input type="checkbox" checked={shown} on:change={toggle} /> Show lyrics on screen</label>

    {#if tapping}
        <p class="next" role="status">Press Space when this line starts ({done + 1}/{queue.length}):<br /><b>{queue[done]}</b></p>
        <button type="button" on:click={() => (queue = [])}>Stop tapping (Esc)</button>
    {:else}
        <textarea aria-label="Paste lyrics" rows="4" bind:value={pasted} placeholder="Paste lyrics, one line per tap" />
        <div class="row">
            <button type="button" disabled={!pasted.trim()} on:click={startTapping}>Start tapping</button>
            <MediaPicker id="timed-lyrics-file" title="Import .srt or .vtt" filter={{ name: "Subtitles", extensions: ["srt", "vtt"] }} on:picked={(e) => picked(e.detail)}>Import .srt / .vtt</MediaPicker>
        </div>
        {#if message}<p role="status">{message}</p>{/if}
    {/if}

    {#if hasLines}
        <div class="row">
            <span>All lines</span>
            <button type="button" on:click={() => save(shiftLines(markers, -0.2))}>-0.2s</button>
            <button type="button" on:click={() => save(shiftLines(markers, 0.2))}>+0.2s</button>
        </div>
        <ul>
            {#each markers as marker, i}
                {#if isLine(marker)}
                    <li>
                        <button type="button" title="Play from here" on:click={() => seek(marker.time)}>{formatTime(marker.time)}</button>
                        <button type="button" aria-label="Earlier 0.2 seconds" on:click={() => save(nudge(markers, i, -0.2))}>-</button>
                        <button type="button" aria-label="Later 0.2 seconds" on:click={() => save(nudge(markers, i, 0.2))}>+</button>
                        <input type="text" aria-label="Lyrics line" value={marker.text} on:change={(e) => save(editLine(markers, i, e.currentTarget.value))} />
                        <button type="button" aria-label="Remove line" on:click={() => save(markers.filter((_, j) => j !== i))}>×</button>
                    </li>
                {/if}
            {/each}
        </ul>
    {/if}
</div>

<style>
    .panel {
        position: absolute;
        top: 8px;
        right: 8px;
        z-index: 20;
        display: flex;
        flex-direction: column;
        gap: 6px;
        width: min(380px, 90%);
        max-height: calc(100% - 70px);
        overflow: auto;
        padding: 10px;
        border: 1px solid var(--line, #555);
        border-radius: 6px;
        background: var(--primary-darkest, #16161c);
        color: var(--text);
        font-size: 12px;
    }
    .row,
    li {
        display: flex;
        align-items: center;
        gap: 4px;
    }
    ul {
        margin: 0;
        padding: 0;
        list-style: none;
        display: flex;
        flex-direction: column;
        gap: 3px;
    }
    textarea,
    input[type="text"] {
        background: var(--primary-darker);
        color: var(--text);
        border: 1px solid var(--line, #555);
        border-radius: 4px;
        padding: 4px 6px;
        font: inherit;
    }
    input[type="text"] {
        flex: 1;
        min-width: 0;
    }
    button {
        padding: 3px 8px;
        border: 1px solid var(--line, #555);
        border-radius: 4px;
        background: var(--primary-lighter);
        color: var(--text);
        cursor: pointer;
    }
    p {
        margin: 0;
    }
</style>
