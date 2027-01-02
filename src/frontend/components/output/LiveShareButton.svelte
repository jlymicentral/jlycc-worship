<script lang="ts">
    import { sendOutgoingChatMessage } from "../chat/chat"
    import { liveShareStatus, startLiveShare, stopLiveShare, moveLiveKeyToMain } from "../../utils/liveShareStore"
    import { onMount } from "svelte"
    import { Main } from "../../../types/IPC/Main"
    import { requestMain } from "../../IPC/main"
    import { makeQrDataUrl } from "../../utils/qr"
    import { disabledServers, ports } from "../../stores"

    let open = false
    let copied = ""
    let hasTeamKey = false

    $: status = $liveShareStatus
    let hasLiveKey = false
    $: hasDeviceKey = hasTeamKey || hasLiveKey
    $: qrUrl = status.url ? makeQrDataUrl(status.url) : ""

    async function refreshTeamKey() {
        try {
            const res = (await requestMain(Main.TEAM_PROGRAMME_KEY_STATUS)) as { hasKey?: boolean } | undefined
            hasTeamKey = Boolean(res?.hasKey)
            await moveLiveKeyToMain()
            hasLiveKey = Boolean((await requestMain(Main.LIVE_SHARE_KEY_STATUS))?.hasKey)
        } catch {
            hasTeamKey = false
        }
    }

    // without internet musicians use the Stage view on this network
    let ip = ""
    onMount(async () => {
        ip = ((await requestMain(Main.IP)) || []).find((a: string) => a !== "localhost") || ""
        await refreshTeamKey()
    })
    $: localUrl = ip && $disabledServers.stage !== true ? `http://${ip}:${Number($ports.stage) || 5511}` : ""

    // The panel floats beside the right column: inside it, its height would push the live controls out of view.
    let toggle: HTMLButtonElement
    let place = ""
    function placePanel() {
        if (!toggle) return
        const r = toggle.getBoundingClientRect()
        const side = r.left > 316 ? `right: ${window.innerWidth - r.left + 8}px;` : `left: ${r.right + 8}px;`
        place = `${side} bottom: ${Math.max(8, window.innerHeight - r.bottom)}px;`
    }

    async function handleToggleOpen() {
        open = !open
        if (open) {
            placePanel()
            await refreshTeamKey()
        }
        if (open && !status.active && hasDeviceKey && !status.busy) {
            await startLiveShare()
        }
    }

    async function handleStart() {
        await startLiveShare()
    }

    async function handleStop() {
        await stopLiveShare()
    }

    // only the link itself, which the QR code already shows
    const webMessage = (url: string) => `Band link: ${url}`
    const localMessage = (url: string) => `Band link (works only on the same Wi-Fi): ${url}`

    let sent = ""
    function sendToChat(message: string) {
        if (!sendOutgoingChatMessage(message, "Operator", undefined, false)) return
        sent = message
        setTimeout(() => (sent = ""), 1500)
    }

    async function handleCopy(message: string) {
        try {
            await navigator.clipboard.writeText(message)
            copied = message
            setTimeout(() => (copied = ""), 1500)
        } catch {
            // Clipboard failure must not interrupt presenting.
        }
    }
</script>

<svelte:window
    on:resize={placePanel}
    on:keydown={(e) => {
        if (e.key === "Escape" && open) open = false
    }}
/>

<div class="live-share">
    <button bind:this={toggle} type="button" class="toggle" class:active={status.active} aria-expanded={open} on:click={handleToggleOpen}>
        {status.active ? "Sharing to Band" : "Share to Band"}
    </button>

    {#if open}
        <div class="panel" style={place}>
            {#if status.error}
                <div class="error">{status.error}</div>
            {/if}

            <div class="hint">Web link</div>

            {#if status.active && status.url}
                <input type="text" readonly value={status.url} aria-label="Musician live link" />
                <div class="copy-row">
                    <button type="button" on:click={() => sendToChat(webMessage(status.url))}>{sent === webMessage(status.url) ? "Sent" : "Send to Team chat"}</button>
                    <button type="button" on:click={() => handleCopy(webMessage(status.url))}>{copied === webMessage(status.url) ? "Copied" : "Copy link"}</button>
                </div>
                {#if qrUrl}
                    <div class="qr-wrap">
                        <img src={qrUrl} alt="Musician live link QR code" />
                    </div>
                {/if}
                <div class="actions">
                    <button type="button" class="stop" on:click={handleStop}>Stop sharing</button>
                </div>
            {:else if !hasDeviceKey}
                <div class="hint">Add your Team Dashboard Read API key in Settings &rarr; Share to start sharing.</div>
            {:else}
                <div class="actions">
                    <button type="button" class="start" disabled={status.busy} on:click={handleStart}>
                        {status.busy ? "Starting..." : "Start sharing"}
                    </button>
                </div>
            {/if}

            <div class="hint">Local network: Stage view (works without internet)</div>
            {#if localUrl}
                <input type="text" readonly value={localUrl} aria-label="Stage view local link" />
                <div class="hint">This link only works on the same Wi-Fi.</div>
                <div class="copy-row">
                    <button type="button" on:click={() => sendToChat(localMessage(localUrl))}>{sent === localMessage(localUrl) ? "Sent" : "Send to Team chat"}</button>
                    <button type="button" on:click={() => handleCopy(localMessage(localUrl))}>{copied === localMessage(localUrl) ? "Copied" : "Copy link"}</button>
                </div>
                <div class="qr-wrap">
                    <img src={makeQrDataUrl(localUrl)} alt="Stage view local QR code" />
                </div>
            {:else}
                <div class="hint">Connect to a network and turn on Stage in Settings &rarr; Connection.</div>
            {/if}
        </div>
    {/if}
</div>

<style>
    .live-share {
        display: flex;
        flex-direction: column;
        gap: 6px;
    }
    button {
        height: 32px;
        border: 1px solid var(--line);
        border-radius: var(--radius);
        background: var(--primary-lighter);
        color: var(--text);
        font: inherit;
        font-size: 12px;
        font-weight: 600;
        padding: 0 10px;
        cursor: pointer;
    }
    button:hover:not(:disabled) {
        border-color: var(--line-strong);
    }
    button:disabled {
        opacity: 0.5;
        cursor: default;
    }
    .toggle {
        width: 100%;
    }
    .toggle.active {
        border-color: var(--live);
        background: rgba(34, 197, 94, 0.16);
    }
    .panel {
        position: fixed;
        z-index: 200; /* above the floating slide toolbar (199) */
        width: 300px;
        max-height: calc(100vh - 16px);
        overflow-y: auto;
        box-shadow: 0 8px 24px rgb(0 0 0 / 0.5);
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 8px;
        border: 1px solid var(--line);
        border-radius: var(--radius);
        background: var(--primary-darker);
        font-size: 12px;
    }
    .copy-row {
        display: flex;
        gap: 6px;
    }
    .copy-row button {
        flex: 1;
    }
    input {
        min-width: 0;
        background: var(--primary-darkest);
        color: var(--text);
        border: 1px solid var(--line);
        border-radius: var(--radius);
        padding: 4px 8px;
        font-size: 11px;
    }
    .qr-wrap {
        display: flex;
        justify-content: center;
    }
    .qr-wrap img {
        width: 128px;
        height: 128px;
        border-radius: 4px;
        background: #fff;
        padding: 4px;
    }
    .actions {
        display: flex;
        justify-content: flex-end;
    }
    .start {
        border-color: var(--live);
    }
    .stop {
        border-color: var(--danger);
        background: var(--danger-soft);
    }
    .error {
        color: #fecaca;
        background: rgba(239, 68, 68, 0.16);
        border: 1px solid rgba(239, 68, 68, 0.5);
        border-radius: var(--radius);
        padding: 6px 8px;
    }
    .hint {
        color: var(--text-muted);
    }
</style>
