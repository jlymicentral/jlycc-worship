<script lang="ts">
    // Look at a slide without sending it. While open, the Go Live button sends the slide shown here.
    import { onDestroy } from "svelte"
    import { activeShow, showsCache } from "../../stores"
    import { stepSlide } from "../../utils/goLive"
    import { getLayoutRef } from "../helpers/show"
    import { previewSlide } from "./slidePreview"

    let open = false
    let index = 0

    $: id = !$activeShow?.type || $activeShow.type === "show" ? $activeShow?.id || "" : ""
    $: show = $showsCache[id]
    $: ref = show ? getLayoutRef(id, $showsCache) : []

    // another song starts at its first slide
    let lastId = ""
    $: if (id !== lastId) {
        lastId = id
        index = 0
    }
    $: clamped = stepSlide(index, 0, ref.length)
    $: previewSlide.set(open && show && ref.length ? clamped : null)
    onDestroy(() => previewSlide.set(null))

    $: lines = (show?.slides?.[ref[clamped]?.id]?.items || []).flatMap((item) => (item.lines || []).map((line) => (line.text || []).map((t) => t.value).join("")))
</script>

{#if show}
    <details bind:open aria-label="Preview a slide without sending it">
        <summary>Preview slide <span>not on screen</span></summary>
        <div class="body">
            <div class="monitor">
                {#each lines as line}
                    <div>{line}</div>
                {:else}
                    <em>No slide text</em>
                {/each}
            </div>
            <div class="controls">
                <span>{ref.length ? clamped + 1 : 0} / {ref.length}</span>
                <div>
                    <button type="button" data-title="Previous slide (preview only)" aria-label="Preview previous slide" disabled={clamped <= 0} on:click={() => (index = stepSlide(clamped, -1, ref.length))}>&#8249;</button>
                    <button type="button" data-title="Next slide (preview only)" aria-label="Preview next slide" disabled={clamped >= ref.length - 1} on:click={() => (index = stepSlide(clamped, 1, ref.length))}>&#8250;</button>
                </div>
            </div>
        </div>
    </details>
{/if}

<style>
    details {
        flex-shrink: 0;
        border-top: 1px solid var(--line);
        background: var(--primary);
    }
    summary {
        display: flex;
        gap: 8px;
        padding: 8px 12px;
        cursor: pointer;
        font-size: 11px;
        font-weight: bold;
        text-transform: uppercase;
        color: var(--text-muted);
    }
    summary::before {
        content: "\25B8";
    }
    details[open] summary::before {
        content: "\25BE";
    }
    summary span {
        margin-inline-start: auto;
        font-weight: normal;
        text-transform: none;
    }
    .body {
        display: flex;
        gap: 10px;
        padding: 0 10px 8px;
    }
    .monitor {
        display: flex;
        flex-direction: column;
        justify-content: center;
        width: 160px;
        aspect-ratio: 1920 / 822;
        padding: 4px;
        overflow: hidden;
        border: 1px solid var(--line);
        border-radius: var(--radius);
        background: #000;
        font-family: "Montserrat", sans-serif;
        font-weight: bold;
        font-size: 10px;
        text-align: center;
    }
    .controls {
        flex: 1;
        display: flex;
        flex-direction: column;
        justify-content: center;
        align-items: center;
        gap: 6px;
        font-size: 12px;
        color: var(--text-muted);
    }
    button {
        width: 40px;
        height: 30px;
        border: 1px solid var(--line);
        border-radius: var(--radius);
        background: var(--primary-lighter);
        color: var(--text);
        font: inherit;
        font-size: 18px;
        cursor: pointer;
    }
    button:disabled {
        opacity: 0.4;
        cursor: default;
    }
</style>
