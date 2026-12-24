<script lang="ts">
    import { onMount } from "svelte"
    import { Main } from "../../../types/IPC/Main"
    import { sendMain } from "../../IPC/main"
    import { listenUpdateStatus, updateStatus } from "../../utils/updateStatus"
    import MaterialButton from "../inputs/MaterialButton.svelte"

    onMount(listenUpdateStatus)

    let dismissed = ""
    $: s = $updateStatus
    $: key = `${s.state}-${s.version}`
    $: text = s.state === "downloaded" ? `Update ready: v${s.version} - installs when you close My Worship` : s.state === "available" && s.url ? `New version v${s.version} available` : ""
</script>

{#if text && dismissed !== key}
    <div class="update-banner" role="status">
        <span>{text}</span>
        {#if s.state === "available" && s.url}
            <MaterialButton variant="outlined" on:click={() => sendMain(Main.URL, s.url || "")}>Download</MaterialButton>
        {/if}
        <MaterialButton icon="close" title="Dismiss" on:click={() => (dismissed = key)} />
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
</style>
