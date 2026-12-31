<script lang="ts">
    import { fade } from "svelte/transition"
    import { acceptLearnOffer, dismissLearnOffer, pendingLearnOffer } from "./listenStore"

    export let inline = false
</script>

{#if $pendingLearnOffer}
    <div class={inline ? "chip inline" : "chip floating"} data-autopilot data-testid="learn-mishearing-offer" transition:fade={{ duration: 80 }}>
        <span>Remember "<b>{$pendingLearnOffer.word}</b>" = <b>{$pendingLearnOffer.bookName}</b>?</span>
        <button type="button" class="go" on:click={acceptLearnOffer}>Remember</button>
        <button type="button" on:click={dismissLearnOffer}>Skip</button>
    </div>
{/if}

<style>
    .chip {
        display: flex;
        gap: 10px;
        align-items: center;
        padding: 8px 12px;
        background-color: var(--primary);
        border: 1px solid #f5a623;
        border-radius: 10px;
        color: var(--text);
        font-size: 12.5px;
    }
    .chip.floating {
        position: fixed;
        z-index: 5003;
        left: 50%;
        bottom: 56px;
        transform: translateX(-50%);
        padding: 10px 14px;
        box-shadow: 0 8px 28px rgb(0 0 0 / 0.5);
    }
    button {
        padding: 5px 10px;
        border-radius: 6px;
        border: 1px solid var(--primary-lighter);
        background: var(--primary-darker);
        color: var(--text);
        cursor: pointer;
    }
    button.go {
        background: #1e8e3e;
        color: #fff;
    }
</style>
