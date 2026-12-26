<script lang="ts">
    // Small corner card, bottom left so it never covers Go Live / Previous / Next on the right.
    import { onMount } from "svelte"
    import { confirmUpdateAction, hasAlertsUpdate, updateReadyText } from "../../../electron/updateLogic"
    import { Main } from "../../../types/IPC/Main"
    import { sendMain } from "../../IPC/main"
    import { autoUpdateConsent } from "../../stores"
    import { dismissUpdateNotice, listenUpdateStatus, outputLive, updateNotice, updateStatus } from "../../utils/updateStatus"
    import MaterialButton from "../inputs/MaterialButton.svelte"

    onMount(listenUpdateStatus)

    $: s = $updateStatus
    $: action = confirmUpdateAction({ mode: s.url ? "notify" : "auto", outputLive: $outputLive, state: s.state })

    // "Update" is for this update only: it does not turn on "Install updates automatically"
    let requested = false
    $: if (!$updateNotice) requested = false
    $: downloading = requested && s.progress !== undefined && s.state !== "downloaded"

    function update() {
        if (action === "open-url") {
            sendMain(Main.URL, s.url || "")
            dismissUpdateNotice()
            return
        }
        sendMain(Main.AUTO_UPDATE_ANSWERED)
        sendMain(Main.AUTO_UPDATE_INSTALL_NOW)
        requested = true
    }
</script>

{#if $updateNotice && hasAlertsUpdate(s) && !$outputLive}
    <aside class="update-notice" aria-label="Update available">
        <header>
            <strong role="status">Update available v{s.version}</strong>
            <button type="button" class="close" aria-label="Close" data-title="Close" on:click={dismissUpdateNotice}>×</button>
        </header>
        {#if s.state === "downloaded" && $autoUpdateConsent}
            <p>{updateReadyText(s.version, true)}</p>
        {/if}
        {#if s.notes?.length}
            <b>What's new</b>
            <ul>
                {#each s.notes.slice(0, 5) as note}
                    <li>{note}</li>
                {/each}
            </ul>
        {/if}
        {#if downloading}
            <progress max="100" value={s.progress} aria-label="Download progress" />
        {/if}
        <div class="buttons">
            <MaterialButton variant="contained" disabled={action === "none" || action === "defer-live" || downloading} on:click={update}>
                {downloading ? `Downloading... ${s.progress}%` : action === "open-url" ? "Download" : "Update"}
            </MaterialButton>
            <MaterialButton variant="outlined" on:click={dismissUpdateNotice}>Later</MaterialButton>
        </div>
    </aside>
{/if}

<style>
    .update-notice {
        position: fixed;
        left: 8px;
        bottom: 36px;
        z-index: 201; /* above the floating add button (199) and programme window (200) */
        width: 280px;
        max-height: calc(100vh - 120px);
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding: 10px;
        font-size: 0.85em;
        background: var(--primary-darker);
        border: 1px solid var(--secondary);
        border-radius: 8px;
        box-shadow: 0 4px 16px rgb(0 0 0 / 0.4);
        color: var(--text);
    }
    p {
        margin: 0;
        white-space: initial;
        overflow-wrap: anywhere;
    }
    header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 8px;
    }
    .close {
        width: 24px;
        height: 24px;
        flex-shrink: 0;
        border: none;
        border-radius: 4px;
        background: transparent;
        color: var(--text);
        font-size: 18px;
        cursor: pointer;
    }
    .close:hover {
        background: var(--hover);
    }
    ul {
        margin: 0;
        padding-inline-start: 18px;
    }
    li {
        white-space: initial;
        overflow-wrap: anywhere;
    }
    progress {
        width: 100%;
        height: 6px;
        accent-color: var(--secondary);
    }
    .buttons {
        display: flex;
        gap: 6px;
    }
    .buttons :global(button) {
        min-height: 0;
        padding: 5px 10px;
    }
</style>
