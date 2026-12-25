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

    // "Update Now" is for this update only: it does not turn on "Install updates automatically"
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
    <aside class="update-notice" role="status">
        <strong>Update available v{s.version}</strong>
        {#if s.state === "downloaded" && $autoUpdateConsent}
            <p>{updateReadyText(s.version, true)}</p>
        {/if}
        {#each (s.notes || []).slice(0, 3) as note}
            <p class="note">{note}</p>
        {/each}
        <div class="buttons">
            <MaterialButton variant="contained" disabled={action === "none" || action === "defer-live" || downloading} on:click={update}>
                {downloading ? `Downloading... ${s.progress}%` : action === "open-url" ? "Download" : "Update Now"}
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
        z-index: 90;
        width: 260px;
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
    .note {
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
        opacity: 0.8;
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
