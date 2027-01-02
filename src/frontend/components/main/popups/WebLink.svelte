<script lang="ts">
    // The one "Web" section of every connect popup: same phone page, reached through myworship.jlycc.org
    import { onMount } from "svelte"
    import { Main } from "../../../../types/IPC/Main"
    import type { WebPage, WebRemoteStatus } from "../../../../types/WebRemote"
    import { requestMain } from "../../../IPC/main"
    import { serverData } from "../../../stores"
    import { makeQrDataUrl } from "../../../utils/qr"
    import { reportFailure } from "../../../ai/failureStore"
    import MaterialToggleSwitch from "../../inputs/MaterialToggleSwitch.svelte"

    export let id: WebPage

    let status: WebRemoteStatus | null = null
    async function refresh(on?: boolean) {
        status = (await requestMain(Main.WEB_REMOTE, { id, on, data: on ? $serverData[id] || {} : undefined })) || status
    }
    onMount(() => {
        refresh()
        const timer = setInterval(() => refresh(), 1000)
        return () => clearInterval(timer)
    })

    $: if (status?.error) reportFailure("web_remote", "Web remote error", status.error)
    $: qr = status?.url ? makeQrDataUrl(status.url) : ""
    $: password = id === "remote" ? $serverData?.remote?.password : id === "controller" ? $serverData?.controller?.pin : ""
</script>

<section class="web" aria-label="Web access">
    <h4>Web (any internet connection)</h4>
    <MaterialToggleSwitch label={status?.on ? "Web access: On" : "Web access: Off"} checked={!!status?.on} on:change={(e) => refresh(e.detail)} />

    {#if status?.on}
        {#if status.connected}
            <img src={qr} alt="Web access QR code" />
            <p class="url">{status.url}</p>
            {#if status.pin}
                <p>Web PIN: <b>{status.pin}</b></p>
                {#if password}<p>The page then asks for its own {id === "controller" ? "PIN" : "password"}: <b>{password}</b></p>{/if}
                <p class="hint">Devices connected: {status.phones}. Anyone with this code and PIN can use this page. Turning it off disconnects them.</p>
            {:else}
                <p class="hint">Devices connected: {status.phones}. No PIN: anyone with this link can view the band screen (view only, no chat or buttons). Turning it off disconnects them and the next link is new.</p>
            {/if}
        {:else}
            <p role="status">Connecting...</p>
        {/if}
        {#if status.error}<p class="error" role="alert">{status.error}</p>{/if}
    {/if}
</section>

<style>
    .web {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 8px;
        text-align: center;
    }
    p {
        white-space: normal;
    }
    img {
        width: 180px;
        height: 180px;
        border-radius: 4px;
        background: #fff;
        padding: 4px;
    }
    .url {
        user-select: text;
        word-break: break-all;
        font-size: 0.8em;
        opacity: 0.85;
    }
    .hint {
        font-size: 0.8em;
        opacity: 0.7;
    }
    .error {
        color: #ffb4a9;
    }
</style>
