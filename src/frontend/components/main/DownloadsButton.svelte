<script lang="ts">
    // Top-bar download status, shown once something was downloaded this session. It only reads state and retries.
    import { mediaDownloads, playerVideos } from "../../stores"
    import { checkSavedFiles, downloads, saveOffline } from "../drawer/player/saveOffline"
    import Icon from "../helpers/Icon.svelte"

    let open = false

    // always mounted in the top bar: keeps "is the saved file here" current
    $: ($playerVideos, void checkSavedFiles())
    $: list = Object.entries($downloads)
    $: active = list.filter(([, d]) => d.status === "downloading")
    $: failed = list.some(([, d]) => d.status === "error")
    $: percent = active.length ? Math.round(active.reduce((sum, [key]) => sum + ($mediaDownloads.get(key)?.progress || 0), 0) / active.length) : 0
    $: label = active.length ? `Downloads: ${percent}%` : failed ? "Downloads: one failed" : "Downloads: done"

    // Escape closes only this list; it must not reach the output shortcuts
    function keydown(e: KeyboardEvent) {
        if (!open || e.key !== "Escape") return
        e.preventDefault()
        e.stopImmediatePropagation()
        open = false
    }
</script>

<svelte:window on:focus={() => checkSavedFiles()} on:click={() => (open = false)} on:keydown|capture={keydown} />

{#if list.length}
    <div class="downloads" role="none" on:click|stopPropagation>
        <button type="button" class="toggle" class:failed={!active.length && failed} class:busy={active.length} style="--percent: {percent}%" aria-label={label} aria-expanded={open} data-title={label} data-testid="downloads-button" on:click={() => (open = !open)}>
            <span class="inner"><Icon id="download" size={0.9} white /></span>
        </button>

        {#if open}
            <ul class="list" aria-label="Downloads" data-testid="downloads-list">
                {#each list as [key, d] (key)}
                    <li>
                        <span class="name" title={d.name}>{d.name}</span>
                        {#if d.status === "downloading"}
                            <span>{$mediaDownloads.get(key)?.progress || 0}%</span>
                        {:else if d.status === "done"}
                            <span class="done" role="img" aria-label="Done"><Icon id="check" size={0.9} white /></span>
                        {:else}
                            <button type="button" on:click={() => saveOffline(d.rid)}>Retry</button>
                            <p>{d.error}</p>
                        {/if}
                    </li>
                {/each}
            </ul>
        {/if}
    </div>
{/if}

<style>
    .downloads {
        position: relative;
        -webkit-app-region: no-drag;
    }
    .toggle {
        width: 30px;
        height: 30px;
        padding: 3px;
        border: 0;
        border-radius: 50%;
        background: #1d7a3a;
        cursor: pointer;
    }
    .toggle.busy {
        background: conic-gradient(var(--secondary, #2dd4bf) var(--percent), rgb(255 255 255 / 0.15) 0);
    }
    .toggle.failed {
        background: #f43f5e;
    }
    .inner {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 100%;
        height: 100%;
        border-radius: 50%;
        background: var(--bg-elevated, #181d2a);
    }

    .inner :global(svg) {
        fill: var(--text, #f1f5f9);
    }

    .list {
        position: absolute;
        top: calc(100% + 12px);
        right: 0;
        width: 300px;
        max-height: 50vh;
        overflow-y: auto;
        margin: 0;
        padding: 6px;
        list-style: none;
        background: var(--bg-panel, #121620);
        border: 1px solid var(--line-strong, rgba(255, 255, 255, 0.14));
        border-radius: 10px;
        box-shadow: 0 16px 40px rgba(0, 0, 0, 0.65);
        z-index: 80;
    }
    li {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        padding: 7px 8px;
    }
    .name {
        flex: 1;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    li button {
        border: 1px solid var(--secondary, #2dd4bf);
        border-radius: 6px;
        padding: 2px 10px;
        background: transparent;
        color: var(--text, #f1f5f9);
        font: inherit;
        cursor: pointer;
    }
    p {
        width: 100%;
        margin: 0;
        color: #fda4af;
        white-space: normal;
        user-select: text;
    }
</style>
