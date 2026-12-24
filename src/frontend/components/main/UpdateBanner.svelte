<script lang="ts">
    import { onMount } from "svelte"
    import { updateReadyText } from "../../../electron/updateLogic"
    import { Main } from "../../../types/IPC/Main"
    import { sendMain } from "../../IPC/main"
    import { autoUpdateConsent } from "../../stores"
    import { listenUpdateStatus, outputLive, updateStatus } from "../../utils/updateStatus"
    import Icon from "../helpers/Icon.svelte"
    import MaterialButton from "../inputs/MaterialButton.svelte"

    onMount(listenUpdateStatus)

    let dismissed = ""
    $: s = $updateStatus
    $: key = `${s.state}-${s.version}`
    $: text = s.state === "downloaded" ? updateReadyText(s.version, $autoUpdateConsent) : s.state === "available" && s.url ? `New version v${s.version} available` : ""
</script>

{#if text && dismissed !== key && !$outputLive}
    <div class="update-banner" role="status">
        <span>{text}</span>
        {#if s.state === "available" && s.url}
            <MaterialButton variant="outlined" on:click={() => sendMain(Main.URL, s.url || "")}>Download</MaterialButton>
        {/if}
        <button type="button" class="close-btn" aria-label="Dismiss" title="Dismiss" on:click={() => (dismissed = key)}>
            <Icon id="close" white />
        </button>
    </div>
{/if}

<style>
    .update-banner {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 10px;
        height: 30px;
        flex-shrink: 0;
        padding: 0 8px;
        font-size: 0.85em;
        background: var(--primary-darkest);
        border-bottom: 1px solid var(--secondary);
        color: var(--text);
    }
    .update-banner :global(button) {
        padding: 2px 10px;
        min-height: 0;
    }
    .close-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        background: transparent;
        border: none;
        border-radius: 4px;
        padding: 2px 6px;
        cursor: pointer;
        color: var(--text);
        opacity: 0.8;
    }
    .close-btn:hover {
        opacity: 1;
        background: var(--hover);
    }
    .close-btn:focus-visible {
        outline: 2px solid var(--secondary);
        outline-offset: 1px;
    }
</style>
