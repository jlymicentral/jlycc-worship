<script lang="ts">
    // Tap words of the live verse to colour them on the screens.
    import { outLocked, outputs } from "../../../stores"
    import { getAllActiveOutputs, setOutput } from "../../helpers/output"
    import { highlightWords, verseWords } from "./verseHighlight"

    $: slide = liveVerse($outputs)
    // the argument only makes this run again when the outputs change
    const liveVerse = (_updater: unknown) => getAllActiveOutputs().find((output) => output.out?.slide?.id === "temp")?.out?.slide
    $: words = slide ? verseWords(slide.plainItems || slide.tempItems || []) : []
    $: picked = slide?.highlight || []
    let open = false

    function show(next: number[]) {
        if ($outLocked) return
        getAllActiveOutputs().forEach((output) => {
            const current = output.out?.slide
            if (current?.id !== "temp") return
            const plainItems = current.plainItems || current.tempItems || []
            setOutput("slide", { ...current, plainItems, highlight: next, tempItems: highlightWords(plainItems, next), instant: true }, false, output.id)
        })
    }
    const toggle = (index: number) => show(picked.includes(index) ? picked.filter((i) => i !== index) : [...picked, index])
</script>

{#if words.length}
    <div class="highlight" data-testid="verse-highlight">
        <div class="head">
            <button type="button" aria-expanded={open} on:click={() => (open = !open)}>{open ? "▾" : "▸"} Highlight words</button>
            {#if picked.length}<button type="button" disabled={$outLocked} on:click={() => show([])}>Remove highlight</button>{/if}
        </div>
        {#if open}
            <div class="words">
                {#each words as word, i}
                    <button type="button" class="word" class:on={picked.includes(i)} aria-pressed={picked.includes(i)} disabled={$outLocked} on:click={() => toggle(i)}>{word}</button>
                {/each}
            </div>
        {/if}
    </div>
{/if}

<style>
    .highlight {
        flex-shrink: 0;
        padding: 4px 8px;
        border-bottom: 1px solid var(--line);
    }
    .head {
        display: flex;
        justify-content: space-between;
        gap: 8px;
    }
    .words {
        display: flex;
        flex-wrap: wrap;
        gap: 3px;
        max-height: 140px;
        overflow-y: auto;
        margin-top: 4px;
    }
    button {
        border: 1px solid var(--line);
        border-radius: 5px;
        background: transparent;
        color: var(--text);
        font: inherit;
        font-size: 12px;
        padding: 2px 6px;
        cursor: pointer;
    }
    .word.on {
        background: #ffd400;
        border-color: #ffd400;
        color: #111;
    }
</style>
