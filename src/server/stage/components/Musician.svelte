<script lang="ts">
    // The musician's own view on their phone or tablet: lead sheet, attached sheet and a personal metronome.
    import { onDestroy } from "svelte"
    import { LEAD_SHEET_CSS, leadSheet, leadSheetHtml } from "../../../frontend/show/leadSheet"
    import { media, output, showsCache } from "../util/stores"
    import { beatsOf, clampBeats, createClick, tapTempo } from "../util/click"

    export let onClose: () => void

    const css = `<sty` + `le>${LEAD_SHEET_CSS}</sty` + `le>`
    const click = createClick()

    let transpose = 0
    let tempo = 120
    let beats = 4
    let running = false
    let muted = localStorage.getItem("metronome_muted") === "true"
    let taps: number[] = []
    let beat = -1
    let songId = ""

    $: show = $showsCache[$output?.out?.slide?.id || ""] as any
    $: sheet = show ? leadSheet(show, transpose) : null
    $: pages = ([] as string[]).concat(($media as any)[show?.sheetMusic?.path || ""] || [])

    // a new song brings its own tempo; while the click runs the musician keeps theirs
    $: if (($output?.out?.slide?.id || "") !== songId && show) {
        songId = $output?.out?.slide?.id || ""
        transpose = 0
        if (!running) {
            tempo = Number(show.meta?.BPM) || tempo
            beats = beatsOf(show.meta?.time || "")
        }
    }

    $: safeBeats = clampBeats(beats)
    $: click.set({ tempo, beats: safeBeats, muted })

    function toggle() {
        running = !running
        if (!running) {
            click.stop()
            return
        }
        click.set({ tempo, beats: safeBeats, muted })
        click.start()
        flash()
    }

    function flash() {
        if (!running) {
            beat = -1
            return
        }
        beat = click.now()
        requestAnimationFrame(flash)
    }

    function mute() {
        muted = !muted
        localStorage.setItem("metronome_muted", String(muted))
    }

    function tap() {
        const result = tapTempo(taps, performance.now())
        taps = result.taps
        if (result.tempo) tempo = result.tempo
    }

    onDestroy(() => {
        running = false
        click.stop()
    })
</script>

<div class="musician" data-testid="musician-view">
    <div class="bar">
        <button type="button" on:click={onClose}>Close</button>
        <button type="button" class:on={running} on:click={toggle}>{running ? "Stop" : "Start"} metronome</button>
        <button type="button" aria-pressed={muted} on:click={mute}>{muted ? "Unmute" : "Mute"}</button>
        <label>BPM <input type="number" aria-label="Tempo" min="30" max="300" bind:value={tempo} /></label>
        <label>Beats <input type="number" aria-label="Beats per bar" min="1" max="16" bind:value={beats} /></label>
        <button type="button" on:click={tap}>Tap</button>
        <span class="beats" aria-hidden="true">
            {#each Array(safeBeats) as _, i}<i class:lit={beat === i} class:accent={i === 0} />{/each}
        </span>
    </div>

    {#if sheet}
        <div class="bar">
            <span>Transpose</span>
            <button type="button" aria-label="Transpose down" disabled={!sheet.key} on:click={() => (transpose -= 1)}>−</button>
            <b>{transpose > 0 ? "+" : ""}{transpose}</b>
            <button type="button" aria-label="Transpose up" disabled={!sheet.key} on:click={() => (transpose += 1)}>+</button>
        </div>
        <!-- leadSheetHtml escapes all song text -->
        {@html css + leadSheetHtml(sheet)}
        {#each pages as page}
            <img src={page} alt="Sheet music" />
        {/each}
    {:else}
        <p>The lead sheet of the live song shows here.</p>
    {/if}
</div>

<style>
    .musician {
        position: fixed;
        inset: 0;
        z-index: 1000;
        overflow: auto;
        background: #fff;
        color: #111;
        font-size: 16px;
    }
    .bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        padding: 8px;
        background: #14161b;
        color: #eef0f4;
    }
    button,
    input {
        font: inherit;
        padding: 8px 12px;
        border-radius: 6px;
        border: 1px solid #555;
        background: #2a2e37;
        color: inherit;
    }
    input {
        width: 70px;
    }
    button.on {
        background: #f0008c;
    }
    .beats {
        display: flex;
        gap: 6px;
    }
    i {
        width: 18px;
        height: 18px;
        border-radius: 50%;
        background: #444;
    }
    i.lit {
        background: #2dd4bf;
    }
    i.lit.accent {
        background: #ffd54f;
    }
    img {
        display: block;
        width: 100%;
    }
    p {
        padding: 20px;
    }
</style>
