<script lang="ts">
    import { fade } from "svelte/transition"
    import { special } from "../../../stores"
    import MaterialToggleSwitch from "../../inputs/MaterialToggleSwitch.svelte"
    import { bibleFastCycleTranslation, bibleFastOpen, bibleFastQuery, bibleFastSelectTick, bibleFastShortcut, bibleFastStatus, bibleFastStep, bibleFastSubmit } from "./bibleFast"

    let input: HTMLInputElement | null = null
    $: if ($bibleFastOpen) setTimeout(() => input?.focus(), 30)
    // after a good Enter: select the text, so typing replaces it and the arrow keys keep stepping
    $: if ($bibleFastSelectTick) input?.select()

    function keydown(e: KeyboardEvent) {
        if (e.key === "Escape") return bibleFastOpen.set(false)
        if (e.key === "Enter") return void bibleFastSubmit()
        if (e.key === "Tab") {
            e.preventDefault()
            return void bibleFastCycleTranslation()
        }
        // the box only holds a reference, so the arrow keys are free for stepping
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
        if (step) {
            e.preventDefault()
            void bibleFastStep(step as 1 | -1)
        }
    }

    function windowKeydown(e: KeyboardEvent) {
        if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.code === "KeyB") {
            const target = e.target as HTMLElement | null
            if (target?.closest("[contenteditable], .edit, .editItem")) return // bold in text editing
            e.preventDefault()
            bibleFastShortcut()
        }
    }
</script>

<svelte:window on:keydown={windowKeydown} />

{#if $bibleFastOpen}
    <div class="bibleFast" transition:fade={{ duration: 50 }}>
        <input bind:this={input} bind:value={$bibleFastQuery} on:keydown={keydown} placeholder="Bible: john 3:16 · 1 cor 13:4-7 · Juan 3:16" spellcheck="false" autocomplete="off" />
        <div class="line" class:error={$bibleFastStatus.error}>
            {#if $bibleFastStatus.text}{$bibleFastStatus.text}{#if $bibleFastStatus.ms !== null}<span class="ms"> · {$bibleFastStatus.ms} ms</span>{/if}{:else}Enter = show · arrows = previous / next verse · Tab = next translation · Esc = close{/if}
        </div>
        <MaterialToggleSwitch label="Go live on Enter (off = preview first)" checked={$special.bibleFastLive !== false} defaultValue={true} on:change={(e) => special.update((a) => ({ ...a, bibleFastLive: e.detail }))} />
    </div>
{/if}

<style>
    .bibleFast {
        position: fixed;
        left: 50%;
        top: 18%;
        transform: translateX(-50%);
        width: 600px;
        max-width: 90%;
        z-index: 5002;
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 12px;
        border-radius: 12px;
        background-color: var(--primary);
        border: 1px solid var(--primary-lighter);
        box-shadow: 0 8px 28px rgb(0 0 0 / 0.5);
    }
    input {
        font-size: 1.4em;
        padding: 10px 14px;
        border-radius: 8px;
        border: 1px solid var(--primary-lighter);
        background-color: var(--primary-darker);
        color: var(--text);
    }
    .line {
        font-size: 0.9em;
        opacity: 0.8;
        min-height: 1.3em;
    }
    .line.error {
        color: #ff8f8f;
        opacity: 1;
    }
    .ms {
        opacity: 0.7;
    }
</style>
