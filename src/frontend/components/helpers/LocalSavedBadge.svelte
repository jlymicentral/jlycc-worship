<script lang="ts">
    import { createEventDispatcher } from "svelte"

    export let state: "cloud" | "downloading" | "local" = "cloud"
    export let progress: number | null = null
    export let downloadLabel = "Download"
    export let localLabel = "On this computer"
    export let localText = ""
    export let overlay = false
    export let disabled = false

    const dispatch = createEventDispatcher<{ download: void }>()
</script>

{#if state === "local"}
    <span
        class="sync-badge local"
        class:overlay
        title={localLabel}
        aria-label={localLabel}
        data-testid="local-saved-badge"
    >
        <span class="circle check" aria-hidden="true">
            <svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
                <path d="M3.2 8.4l3.1 3.1 6.5-6.6" />
            </svg>
        </span>
        {#if localText}<span class="badge-text">{localText}</span>{/if}
    </span>
{:else if state === "downloading"}
    <span
        class="sync-badge downloading"
        class:overlay
        role="status"
        aria-label={progress !== null ? `Downloading ${progress}%` : "Downloading"}
        data-testid="sync-downloading-badge"
    >
        <span class="progress-pill">{progress !== null ? `${progress}%` : "..."}</span>
    </span>
{:else}
    <button
        type="button"
        class="sync-badge cloud"
        class:overlay
        title={downloadLabel}
        aria-label={downloadLabel}
        {disabled}
        data-testid="cloud-download-btn"
        on:click|stopPropagation={() => dispatch("download")}
    >
        <span class="circle cloud-circle" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M7 18a4.6 4.4 0 0 1 0-9 5 4.5 0 0 1 11 2h1a3.5 3.5 0 0 1 0 7h-1" />
                <path d="M12 13v8" />
                <path d="M9 18l3 3 3-3" />
            </svg>
        </span>
    </button>
{/if}

<style>
    .sync-badge {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        flex-shrink: 0;
        white-space: nowrap;
    }

    .sync-badge.overlay {
        position: absolute;
        top: 6px;
        right: 6px;
        filter: drop-shadow(0 1px 3px rgba(0, 0, 0, 0.6));
    }

    .sync-badge.local.overlay,
    .sync-badge.downloading.overlay {
        pointer-events: none;
    }

    button.sync-badge.cloud {
        padding: 2px;
        border: 0;
        background: transparent;
        cursor: pointer;
        border-radius: 999px;
    }
    button.sync-badge.cloud:hover:not(:disabled) .cloud-circle {
        background: var(--secondary, #2dd4bf);
        color: #052e16;
        border-color: var(--secondary, #2dd4bf);
    }
    button.sync-badge.cloud:focus-visible {
        outline: 2px solid var(--secondary, #2dd4bf);
        outline-offset: 2px;
    }
    button.sync-badge.cloud:disabled {
        opacity: 0.45;
        cursor: default;
    }

    .circle {
        width: 24px;
        height: 24px;
        border-radius: 999px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
    }

    .circle.check {
        width: 20px;
        height: 20px;
        background: #22c55e;
        color: #052e16;
    }

    .circle.cloud-circle {
        background: rgba(15, 23, 42, 0.82);
        border: 1px solid rgba(255, 255, 255, 0.25);
        color: #e2e8f0;
        transition: background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease;
    }

    .progress-pill {
        padding: 2px 7px;
        border-radius: 999px;
        background: rgba(15, 23, 42, 0.88);
        border: 1px solid var(--secondary, #2dd4bf);
        color: var(--text, #f1f5f9);
        font-size: 10.5px;
        font-weight: 700;
    }

    .badge-text {
        font-size: 11px;
        font-weight: 600;
        color: #22c55e;
    }
</style>
