<script lang="ts">
    import { onDestroy } from "svelte"
    import type { WebRemoteStatus } from "../../../types/WebRemote"
    import { Main } from "../../../types/IPC/Main"
    import { requestMain, sendMain } from "../../IPC/main"
    import { os, ports, serverData, special } from "../../stores"
    import { makeQrDataUrl } from "../../utils/qr"
    import { generateSixDigitCode } from "../../ai/command/commandParser"
    import CommandChatbox from "../../ai/components/CommandChatbox.svelte"
    import { chatMessages, clearStageMessage, sendOutgoingChatMessage, sendQuickMessage, stageMessage } from "./chat"

    let activeTab: "team" | "ai" = "team"
    let draft = ""
    let sendToStage = false

    // Team access card (Web + Local QR, 6-digit one-time code, hidden IP behind "Show address")
    let shareOpen = false
    let showAddress = false
    let webStatus: WebRemoteStatus | null = null
    let localIp = ""
    let teamCode = ""
    let prevStagePass: string | null = null
    let poll: ReturnType<typeof setInterval> | null = null

    const QUICK_MESSAGES = ["Repeat chorus", "Mic up", "Ready"]

    $: localPort = $ports?.stage || 5511
    $: localHost = $special?.connectionHostname ? `${$os.name.toLowerCase()}${$os.platform === "win32" ? ".local" : ""}` : localIp
    $: localUrl = localHost && localHost !== "localhost" ? `http://${localHost}:${localPort}` : ""
    $: localQr = localUrl ? makeQrDataUrl(localUrl) : ""
    $: webQr = webStatus?.url ? makeQrDataUrl(webStatus.url) : ""
    $: displayCode = webStatus?.pin && /^\d{6}$/.test(webStatus.pin) ? webStatus.pin : teamCode

    function formatTime(ts: number): string {
        const d = new Date(ts)
        return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    }

    function sendTeam() {
        const text = draft.trim()
        if (!text) return
        draft = ""
        sendOutgoingChatMessage(text, "Operator", undefined, sendToStage)
    }

    async function openTeamAccess() {
        shareOpen = true
        showAddress = false
        if (!localIp) {
            const ips = (await requestMain(Main.IP)) || []
            localIp = ips.find((a: string) => a !== "localhost") || "localhost"
        }
        // Reuse stage web remote (chat-only, never exposes slide control)
        const st = await requestMain(Main.WEB_REMOTE, { id: "stage", on: true, data: $serverData?.stage || {} })
        if (st) webStatus = st

        const pin = st?.pin && /^\d{6}$/.test(st.pin) ? st.pin : generateSixDigitCode()
        teamCode = pin

        if (prevStagePass === null) prevStagePass = $serverData?.stage?.password || ""
        const nextStage = { ...($serverData?.stage || {}), password: pin }
        serverData.update((d) => ({ ...d, stage: nextStage }))
        sendMain(Main.SERVER_DATA, { ...$serverData, stage: nextStage })

        if (!poll) {
            poll = setInterval(async () => {
                if (!shareOpen) return
                const s = await requestMain(Main.WEB_REMOTE, { id: "stage" })
                if (s) webStatus = s
            }, 1500)
        }
    }

    async function endTeamAccess() {
        if (poll) {
            clearInterval(poll)
            poll = null
        }
        await requestMain(Main.WEB_REMOTE, { id: "stage", on: false })
        if (prevStagePass !== null) {
            const restored = { ...($serverData?.stage || {}), password: prevStagePass }
            serverData.update((d) => ({ ...d, stage: restored }))
            sendMain(Main.SERVER_DATA, { ...$serverData, stage: restored })
            prevStagePass = null
        }
        webStatus = null
        teamCode = ""
        shareOpen = false
        showAddress = false
    }

    onDestroy(() => {
        if (poll) clearInterval(poll)
    })
</script>

<section class="live-chat-dock" data-testid="live-chat-dock" aria-label="Team and AI Chat">
    <div class="dock-tabs">
        <button type="button" class="dock-tab" class:active={activeTab === "team"} on:click={() => (activeTab = "team")}>Team</button>
        <button type="button" class="dock-tab" class:active={activeTab === "ai"} on:click={() => (activeTab = "ai")}>AI</button>
        {#if activeTab === "team"}
            <button type="button" class="dock-share" class:active={shareOpen} on:click={() => (shareOpen ? endTeamAccess() : openTeamAccess())}>
                {shareOpen ? "End access" : "Share to team"}
            </button>
        {/if}
    </div>

    {#if activeTab === "team"}
        {#if shareOpen}
            <div class="team-access" data-testid="team-chat-access">
                <div class="code-line">
                    <span>6-digit code:</span>
                    <strong class="code">{displayCode || "------"}</strong>
                    <button type="button" class="end-btn" on:click={endTeamAccess}>End access</button>
                </div>
                <div class="qr-pair">
                    <div class="qr-box">
                        <span class="qr-lbl">Web (chat-only)</span>
                        {#if webStatus?.connected && webQr}
                            <img src={webQr} alt="Web team chat QR" />
                        {:else}
                            <span class="qr-msg">{webStatus?.error || "Connecting..."}</span>
                        {/if}
                    </div>
                    <div class="qr-box">
                        <span class="qr-lbl">Local network</span>
                        {#if localQr}
                            <img src={localQr} alt="Local network team chat QR" />
                            <button type="button" class="addr-btn" on:click={() => (showAddress = !showAddress)}>
                                {showAddress ? "Hide address" : "Show address"}
                            </button>
                            {#if showAddress}<span class="addr">{localUrl}</span>{/if}
                        {:else}
                            <span class="qr-msg">No LAN IP</span>
                        {/if}
                    </div>
                </div>
            </div>
        {/if}

        <div class="team-feed" aria-live="polite">
            {#if $chatMessages.length === 0}
                <div class="empty">Team chat messages appear here (never shown on public outputs).</div>
            {:else}
                {#each $chatMessages.slice(-20) as msg (msg.id)}
                    <div class="msg-row" class:out={msg.direction === "outgoing"}>
                        <span class="msg-meta"><strong>{msg.sender}</strong> <span>{formatTime(msg.timestamp)}</span></span>
                        <span class="msg-text">{msg.text}</span>
                    </div>
                {/each}
            {/if}
        </div>

        <div class="quick-row">
            {#each QUICK_MESSAGES as q}
                <button type="button" class="q-btn" on:click={() => sendQuickMessage(q)}>{q}</button>
            {/each}
            {#if $stageMessage}
                <button type="button" class="q-btn clear" on:click={clearStageMessage}>Clear stage</button>
            {/if}
        </div>

        <form class="team-form" on:submit|preventDefault={sendTeam}>
            <input type="text" bind:value={draft} maxlength="300" placeholder="Message team..." aria-label="Team chat message" />
            <button type="submit">Send</button>
        </form>
        <label class="stage-toggle">
            <input type="checkbox" bind:checked={sendToStage} />
            <span>Send to stage screen (never public output)</span>
        </label>
    {:else}
        <CommandChatbox />
    {/if}
</section>

<style>
    .live-chat-dock {
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding: 7px 10px 9px;
        background: var(--primary);
        border-top: 1px solid var(--line, #2a2e37);
        font-size: 12px;
        flex-shrink: 0;
    }
    .dock-tabs { display: flex; align-items: center; gap: 4px; border-bottom: 1px solid var(--line, #2a2e37); padding-bottom: 5px; }
    .dock-tab {
        height: 24px;
        padding: 0 10px;
        border: none;
        border-bottom: 2px solid transparent;
        background: transparent;
        color: var(--text-muted);
        font: inherit;
        font-weight: 700;
        cursor: pointer;
    }
    .dock-tab.active { color: var(--text); border-bottom-color: var(--secondary, #e04a32); }
    .dock-share, .end-btn, .addr-btn {
        margin-left: auto;
        font-size: 10.5px;
        font-weight: 600;
        padding: 2px 8px;
        border-radius: 4px;
        border: 1px solid var(--line, #2a2e37);
        background: var(--primary-lighter);
        color: var(--text);
        cursor: pointer;
    }
    .dock-share.active, .end-btn { border-color: #e54832; background: rgba(229, 72, 50, 0.16); color: #ffb4a9; }
    .team-access {
        border: 1px solid var(--line, #2a2e37);
        border-radius: 6px;
        padding: 8px;
        background: var(--primary-darker);
        display: flex;
        flex-direction: column;
        gap: 6px;
    }
    .code-line { display: flex; align-items: center; gap: 8px; }
    .code { font-size: 15px; letter-spacing: 0.12em; color: #fff; }
    .qr-pair { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .qr-box { display: flex; flex-direction: column; align-items: center; gap: 4px; text-align: center; }
    .qr-lbl { font-size: 10.5px; font-weight: 600; }
    .qr-box img { width: 88px; height: 88px; background: #fff; padding: 3px; border-radius: 4px; }
    .qr-msg, .addr { font-size: 10px; opacity: 0.8; word-break: break-all; white-space: normal; }
    .team-feed {
        max-height: 92px;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 4px;
        padding: 4px 6px;
        border-radius: 5px;
        background: var(--primary-darkest, #0c0d10);
        border: 1px solid var(--line, #2a2e37);
    }
    .empty { font-size: 11px; opacity: 0.65; white-space: normal; }
    .msg-row { display: flex; flex-direction: column; gap: 1px; }
    .msg-meta { font-size: 10px; opacity: 0.7; display: flex; gap: 6px; }
    .msg-text { font-size: 11.5px; white-space: normal; word-break: break-word; }
    .quick-row { display: flex; flex-wrap: wrap; gap: 4px; }
    .q-btn {
        height: 22px;
        padding: 0 7px;
        border-radius: 4px;
        border: 1px solid var(--line, #2a2e37);
        background: var(--primary-darker);
        color: var(--text);
        font: inherit;
        font-size: 10.5px;
        cursor: pointer;
    }
    .q-btn.clear { border-color: #e54832; color: #ffb4a9; }
    .team-form { display: flex; gap: 5px; }
    .team-form input {
        flex: 1;
        min-width: 0;
        height: 28px;
        padding: 0 8px;
        border-radius: var(--radius, 6px);
        border: 1px solid var(--line, #2a2e37);
        background: var(--primary-darkest, #0c0d10);
        color: var(--text);
        font: inherit;
        font-size: 12px;
    }
    .team-form button {
        height: 28px;
        padding: 0 10px;
        border-radius: var(--radius, 6px);
        border: 1px solid var(--line, #2a2e37);
        background: var(--primary-lighter);
        color: var(--text);
        font: inherit;
        font-weight: 600;
        cursor: pointer;
    }
    .stage-toggle { display: flex; align-items: center; gap: 6px; font-size: 11px; opacity: 0.85; cursor: pointer; }
    .stage-toggle input { margin: 0; }
</style>
